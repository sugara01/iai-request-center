import crypto from 'node:crypto';
import nodemailer from 'nodemailer';

const COMMON_PLACEHOLDERS = new Set([
  'request_id', 'requester_name', 'requester_email', 'current_status', 'created_date',
  'updated_date', 'action_date', 'application_name', 'display_name', 'email',
  'account_status',
]);

const VEHICLE_PLACEHOLDERS = new Set([
  'destination', 'destination_detail', 'pickup_date', 'pickup_time', 'pickup_point',
  'purpose', 'admin_decision', 'admin_notes', 'plant_director_decision', 'plant_director_notes',
]);

const MEAL_PLACEHOLDERS = new Set([
  'service_date', 'department', 'start_date', 'end_date', 'duration_hours',
  'meal_category', 'quantity', 'additional',
]);

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;',
  }[character]));
}

function sanitizeError(error) {
  const message = error instanceof Error ? error.message : String(error ?? 'SMTP delivery failed');
  return message
    .replace(/(?:password|pass|secret|token|authorization)\s*[:=]\s*\S+/gi, '$1=[REDACTED]')
    .replace(/Bearer\s+[A-Za-z0-9._~+\/=-]+/gi, 'Bearer [REDACTED]')
    .slice(0, 2000);
}

function templatePlaceholders(module) {
  const placeholders = new Set(COMMON_PLACEHOLDERS);
  if (module === 'vehicle') VEHICLE_PLACEHOLDERS.forEach((item) => placeholders.add(item));
  if (module === 'meal') MEAL_PLACEHOLDERS.forEach((item) => placeholders.add(item));
  return placeholders;
}

export function validateTemplatePlaceholders(module, text) {
  const allowed = templatePlaceholders(module);
  const placeholders = [...String(text).matchAll(/\{\{([a-z0-9_]+)\}\}/gi)].map((match) => match[1].toLowerCase());
  return [...new Set(placeholders.filter((placeholder) => !allowed.has(placeholder)))];
}

export function renderTemplate(template, values, language) {
  const subject = language === 'en' ? template.subject_en : template.subject_id;
  const body = language === 'en' ? template.body_en : template.body_id;
  const replace = (text) => String(text).replace(/\{\{([a-z0-9_]+)\}\}/gi, (_match, key) => (
    escapeHtml(values[key.toLowerCase()] ?? '')
  ));
  return { subject: replace(subject), html: replace(body) };
}

function encryptionKey() {
  const secret = process.env.SMTP_CREDENTIAL_ENCRYPTION_KEY;
  if (!secret) return null;
  return crypto.createHash('sha256').update(secret).digest();
}

export function encryptPassword(password) {
  const key = encryptionKey();
  if (!key) throw new Error('SMTP credential encryption is not configured.');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(password, 'utf8'), cipher.final()]);
  return {
    ciphertext: ciphertext.toString('base64'),
    iv: iv.toString('base64'),
    tag: cipher.getAuthTag().toString('base64'),
  };
}

export function decryptPassword(row) {
  const key = encryptionKey();
  if (!key || !row?.encrypted_password || !row?.password_iv || !row?.password_tag) return null;
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      key,
      Buffer.from(row.password_iv, 'base64'),
    );
    decipher.setAuthTag(Buffer.from(row.password_tag, 'base64'));
    return Buffer.concat([
      decipher.update(Buffer.from(row.encrypted_password, 'base64')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

export async function getSmtpSettings(pool) {
  const { rows } = await pool.query('SELECT * FROM smtp_settings WHERE id = 1');
  const row = rows[0];
  if (!row) {
    return {
      enabled: false, host: '', port: 25, security: 'None',
      authenticationRequired: false, username: '', passwordConfigured: false,
      senderEmail: '', senderName: '', replyTo: '', connectionTimeoutMs: 10000,
      maximumRetryAttempts: 3, status: 'NotConfigured', lastTestStatus: null, lastTestAt: null,
    };
  }
  return {
    enabled: row.enabled,
    host: row.host ?? '',
    port: row.port,
    security: row.security,
    authenticationRequired: row.authentication_required,
    username: row.username ?? '',
    passwordConfigured: Boolean(row.encrypted_password),
    senderEmail: row.sender_email ?? '',
    senderName: row.sender_name ?? '',
    replyTo: row.reply_to ?? '',
    connectionTimeoutMs: row.connection_timeout_ms,
    maximumRetryAttempts: row.maximum_retry_attempts,
    status: !row.host || !row.sender_email
      ? 'NotConfigured'
      : !row.enabled
        ? 'Disabled'
        : row.last_test_status === 'Connected'
          ? 'Connected'
          : row.last_test_status === 'Failed'
            ? 'ConnectionFailed'
            : 'Configured',
    lastTestStatus: row.last_test_status,
    lastTestAt: row.last_test_at,
  };
}

export function requireEmailAddress(value, field) {
  const email = String(value ?? '').trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new Error(`${field} must be a valid email address.`);
  }
  return email;
}

export async function getRoleRecipients(pool, role, excludeEmail) {
  const column = role === 'vehicle_admin'
    ? 'vehicle_admin'
    : role === 'meal_admin'
      ? 'meal_admin'
      : role === 'approver_doa'
        ? 'approver_doa'
        : null;
  if (!column) return [];
  const { rows } = await pool.query(
    `SELECT email FROM users
     WHERE is_active = TRUE AND ${column} = TRUE
       AND ($1::TEXT IS NULL OR LOWER(email) <> LOWER($1))
     ORDER BY email`,
    [excludeEmail ?? null],
  );
  return [...new Set(rows.map((row) => String(row.email).trim().toLowerCase()))];
}

export async function createTransport(pool) {
  const { rows } = await pool.query('SELECT * FROM smtp_settings WHERE id = 1');
  const row = rows[0];
  if (!row?.enabled || !row.host || !row.sender_email) {
    throw new Error('SMTP is not configured or disabled.');
  }
  const transportOptions = {
    host: row.host,
    port: row.port,
    secure: row.security === 'SSL/TLS',
    requireTLS: row.security === 'STARTTLS',
    connectionTimeout: row.connection_timeout_ms,
  };
  if (row.authentication_required) {
    const password = decryptPassword(row);
    if (!row.username || !password) throw new Error('SMTP authentication credentials are incomplete.');
    transportOptions.auth = { user: row.username, pass: password };
  }
  return { row, transporter: nodemailer.createTransport(transportOptions) };
}

export async function testSmtpConnection(pool) {
  const { row, transporter } = await createTransport(pool);
  await transporter.verify();
  await pool.query(
    `UPDATE smtp_settings SET last_test_status = 'Connected', last_test_at = NOW(), updated_at = NOW()
     WHERE id = 1`,
  );
  return { success: true, status: 'Connected' };
}

export async function sendTestEmail(pool, recipient, language = 'id') {
  const email = requireEmailAddress(recipient, 'Recipient');
  const { row, transporter } = await createTransport(pool);
  const result = await transporter.sendMail({
    from: row.sender_name ? `"${row.sender_name}" <${row.sender_email}>` : row.sender_email,
    to: email,
    replyTo: row.reply_to || undefined,
    subject: language === 'en' ? 'IAI Request Center SMTP Test' : 'Tes SMTP IAI Request Center',
    text: language === 'en'
      ? 'This is a test email from IAI Request Center.'
      : 'Ini adalah email uji dari IAI Request Center.',
  });
  return { success: true, messageId: String(result.messageId ?? '') };
}

export async function resolveCcRecipients(pool, { module, toRecipient }, values = {}) {
  if (!['vehicle', 'meal'].includes(module)) return { cc: [], warning: null };
  const { rows: rules } = await pool.query(
    `SELECT r.*
     FROM email_recipient_rules r
     WHERE r.module = $1`,
    [module],
  );
  const rule = rules[0];
  if (!rule?.enabled) return { cc: [], warning: null };

  const cc = new Set();
  const { rows: fixedUsers } = await pool.query(
    `SELECT u.email
     FROM email_recipient_rule_users ru
     JOIN users u ON u.id = ru.user_id
     WHERE ru.rule_id = $1 AND u.is_active = TRUE
     ORDER BY LOWER(u.email)`,
    [rule.id],
  );
  for (const row of fixedUsers) {
    try {
      cc.add(requireEmailAddress(row.email, 'CC recipient'));
    } catch {
      // Invalid or stale user addresses are ignored.
    }
  }

  let warning = null;
  if (module === 'vehicle' && rule.include_requester_manager) {
    const requesterEmail = String(values.requester_email ?? '').trim();
    if (requesterEmail) {
      const { rows: requesters } = await pool.query(
        `SELECT requester_manager_email
         FROM users
         WHERE LOWER(email) = LOWER($1) AND is_active = TRUE`,
        [requesterEmail],
      );
      const managerEmail = requesters[0]?.requester_manager_email;
      if (!String(managerEmail ?? '').trim()) {
        warning = 'Requester manager email is missing.';
      } else {
        try {
          cc.add(requireEmailAddress(managerEmail, 'Requester manager'));
        } catch {
          warning = 'Requester manager email is invalid.';
        }
      }
    } else {
      warning = 'Requester email is unavailable.';
    }
  }

  const normalizedTo = String(toRecipient ?? '').trim().toLowerCase();
  cc.delete(normalizedTo);
  return { cc: [...cc], warning };
}

export async function enqueueEmail(pool, {
  eventType,
  module,
  relatedRequestId,
  recipient,
  templateKey,
  idempotencyKey,
  values,
  language = 'id',
  createdBy,
}) {
  const normalizedRecipient = requireEmailAddress(recipient, 'Recipient');
  const routing = await resolveCcRecipients(pool, {
    module,
    toRecipient: normalizedRecipient,
  }, values);
  const cc = routing.cc;
  const resolutionWarning = routing.warning;
  const { rows } = await pool.query(
    'SELECT * FROM email_templates WHERE template_key = $1 AND is_active = TRUE',
    [templateKey],
  );
  const template = rows[0];
  if (!template) return null;
  const rendered = renderTemplate(template, values, language);
  const fullIdempotencyKey = `${idempotencyKey}:${normalizedRecipient}`;
  const { rows: inserted } = await pool.query(
    `INSERT INTO email_deliveries (
       event_type, module, related_request_id, recipient, subject, template_key,
       status, idempotency_key, rendered_html, created_by, cc, resolution_warning
     ) VALUES ($1,$2,$3,$4,$5,$6,'Queued',$7,$8,$9,$10::TEXT[],$11)
     ON CONFLICT (idempotency_key, recipient) DO NOTHING
     RETURNING id`,
    [
      eventType, module, relatedRequestId ?? null, normalizedRecipient, rendered.subject,
      templateKey, fullIdempotencyKey, rendered.html, createdBy ?? null, cc, resolutionWarning,
    ],
  );
  return inserted[0] ?? null;
}

export async function processEmailQueue(pool, limit = 10) {
  const { rows: deliveries } = await pool.query(
    `SELECT * FROM email_deliveries
     WHERE status = 'Queued'
       AND (next_attempt_at IS NULL OR next_attempt_at <= NOW())
     ORDER BY created_at ASC
     LIMIT $1
     FOR UPDATE SKIP LOCKED`,
    [limit],
  );
  for (const delivery of deliveries) {
    await deliverEmail(pool, delivery);
  }
}

async function deliverEmail(pool, delivery) {
  let transport;
  try {
    transport = await createTransport(pool);
  } catch (error) {
    await failDelivery(pool, delivery, error);
    return;
  }
  const attemptNumber = delivery.attempt_count + 1;
  await pool.query(
    `UPDATE email_deliveries SET attempt_count = $2 WHERE id = $1`,
    [delivery.id, attemptNumber],
  );
  try {
    const result = await transport.transporter.sendMail({
      from: transport.row.sender_name
        ? `"${transport.row.sender_name}" <${transport.row.sender_email}>`
        : transport.row.sender_email,
      to: delivery.recipient,
      replyTo: transport.row.reply_to || undefined,
      cc: delivery.cc,
      bcc: delivery.bcc,
      subject: delivery.subject,
      html: delivery.rendered_html,
    });
    await pool.query(
      `UPDATE email_deliveries
       SET status = 'Sent', smtp_response = $2, sent_at = NOW(), next_attempt_at = NULL
       WHERE id = $1`,
      [delivery.id, String(result.response ?? result.messageId ?? 'Sent').slice(0, 2000)],
    );
    await pool.query(
      `INSERT INTO email_delivery_attempts
       (delivery_id, attempt_number, status, smtp_response)
       VALUES ($1,$2,'Sent',$3)`,
      [delivery.id, attemptNumber, String(result.response ?? result.messageId ?? 'Sent').slice(0, 2000)],
    );
  } catch (error) {
    await failDelivery(pool, delivery, error, attemptNumber);
  }
}

async function failDelivery(pool, delivery, error, attemptNumber = delivery.attempt_count) {
  const settings = await getSmtpSettings(pool);
  const maxAttempts = settings.maximumRetryAttempts;
  const nextAttempt = attemptNumber < maxAttempts
    ? [60000, 300000, 900000][Math.max(0, attemptNumber - 1)]
    : null;
  const message = sanitizeError(error);
  await pool.query(
    `UPDATE email_deliveries
     SET status = 'Queued',
         error_message = $2,
         failed_at = CASE WHEN $3::BOOLEAN THEN NOW() ELSE failed_at END,
         next_attempt_at = CASE WHEN $4::BIGINT IS NULL THEN NULL ELSE NOW() + ($4::BIGINT * INTERVAL '1 millisecond') END
     WHERE id = $1`,
    [delivery.id, message, nextAttempt === null, nextAttempt],
  );
  if (nextAttempt === null) {
    await pool.query(
      `UPDATE email_deliveries SET status = 'Failed', failed_at = NOW() WHERE id = $1`,
      [delivery.id],
    );
  }
  await pool.query(
    `INSERT INTO email_delivery_attempts
     (delivery_id, attempt_number, status, error_message)
     VALUES ($1,$2,'Failed',$3)`,
    [delivery.id, Math.max(1, attemptNumber), message],
  );
}
