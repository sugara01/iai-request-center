import assert from 'node:assert/strict';
import test from 'node:test';
import {
  enqueueMealRequestEmails,
  enqueueMealStatusEmail,
  enqueueVehicleStatusEmail,
  enqueueVehicleSubmittedEmail,
} from './email-event-delivery.mjs';
import { processEmailQueue } from './email.mjs';

const requesterEmail = 'requester@example.com';
const actorEmail = 'actor@example.com';
const vehicleRequest = {
  request_number: 'RQ2612030102',
  requester_name: 'Riyan Sugara',
  requester_email: requesterEmail,
  current_status_key: 'Submitted',
  created_at: '2026-12-03T02:00:00.000Z',
  last_update: '2026-12-03T02:00:00.000Z',
  destination_key: 'Plant A',
  destination_other: null,
  pickup_date: '2026-12-04',
  pickup_time: '09:30',
  pickup_point: 'Main Gate',
  purpose: 'Site inspection',
  admin_decision_key: null,
  admin_note: null,
  director_decision_key: null,
  director_note: null,
};
const mealRequest = {
  request_id: 'EMR-261203-10',
  record_id: 'EMR-261203-10-20261204',
  requester_name: 'Ayu Lestari',
  requester_email: requesterEmail,
  service_date: '2026-12-04',
  department: 'Operations',
  purpose: 'Maintenance',
  start_date: '2026-12-04',
  end_date: '2026-12-04',
  duration_hours: 3,
  meal_category: 'Dinner',
  quantity: 4,
  additional: '',
  current_status: 'Submitted',
  created_at: '2026-12-03T02:00:00.000Z',
};

function createEmailPool({
  roleRecipients = {},
  ccRecipients = [],
  requesterManagerEmail = 'manager@example.com',
  templatesActive = true,
} = {}) {
  const state = { deliveries: [], audit: [], roleQueries: [] };
  let nextId = 1;
  return {
    state,
    async query(sql, params = []) {
      const statement = sql.replace(/\s+/g, ' ').trim();
      if (statement.startsWith('SELECT id, email FROM users')) {
        const role = ['vehicle_admin', 'meal_admin', 'approver_doa']
          .find((candidate) => statement.includes(`${candidate} = TRUE`));
        state.roleQueries.push(role);
        return { rows: (roleRecipients[role] ?? []).map((email, index) => ({ id: index + 1, email })) };
      }
      if (statement.startsWith('SELECT r.* FROM email_recipient_rules')) {
        return {
          rows: [{
            id: 1,
            module: params[0],
            enabled: true,
            include_requester_manager: params[0] === 'vehicle',
          }],
        };
      }
      if (statement.startsWith('SELECT u.email FROM email_recipient_rule_users')) {
        return { rows: ccRecipients.map((email) => ({ email })) };
      }
      if (statement.startsWith('SELECT requester_manager_email FROM users')) {
        return { rows: [{ requester_manager_email: requesterManagerEmail }] };
      }
      if (statement.startsWith('SELECT * FROM email_templates')) {
        return {
          rows: templatesActive
            ? [{
              subject_id: 'Request {{request_id}}',
              subject_en: 'Request {{request_id}}',
              body_id: '<p>{{requester_email}}</p>',
              body_en: '<p>{{requester_email}}</p>',
            }]
            : [],
        };
      }
      if (statement.startsWith('INSERT INTO email_deliveries')) {
        state.deliveries.push({
          eventType: params[0],
          module: params[1],
          relatedRequestId: params[2],
          recipient: params[3],
          subject: params[4],
          templateKey: params[5],
          idempotencyKey: params[6],
          html: params[7],
          createdBy: params[8],
          cc: params[9],
          warning: params[10],
        });
        return { rows: [{ id: nextId++ }] };
      }
      if (statement.startsWith('INSERT INTO audit_log')) {
        state.audit.push({
          actor: params[0],
          entityId: params[1],
          action: params[2],
          details: JSON.parse(params[3]),
        });
        return { rows: [] };
      }
      throw new Error(`Unexpected email test query: ${statement}`);
    },
  };
}

function assertUniqueRecipients(deliveries, requester, actor, expectedTo, expectedCc) {
  const toRecipients = deliveries.map((delivery) => delivery.recipient);
  const ccRecipients = deliveries.flatMap((delivery) => delivery.cc);
  assert.deepEqual(new Set(toRecipients), new Set(expectedTo));
  assert.equal(toRecipients.filter((email) => email === requester).length, 1);
  assert.ok(!toRecipients.includes(actor));
  assert.equal(new Set(ccRecipients).size, ccRecipients.length);
  assert.deepEqual(new Set(ccRecipients), new Set(expectedCc));
  assert.ok(ccRecipients.every((email) => !toRecipients.includes(email)));
  assert.ok(deliveries.filter((delivery) => delivery.cc.length > 0).length <= 1);
}

const commonCc = [
  'REQUESTER@example.com',
  'ADMIN@example.com',
  'configured@example.com',
  'CONFIGURED@example.com',
];

test('Vehicle Submitted queues requester and admins once with deduplicated configured CC', async () => {
  const pool = createEmailPool({
    roleRecipients: {
      vehicle_admin: [
        requesterEmail.toUpperCase(),
        'admin@example.com',
        'ADMIN@example.com',
        'manager@example.com',
      ],
    },
    ccRecipients: commonCc,
  });

  await enqueueVehicleSubmittedEmail(pool, vehicleRequest, actorEmail);

  assertUniqueRecipients(
    pool.state.deliveries,
    requesterEmail,
    actorEmail,
    [requesterEmail, 'admin@example.com', 'manager@example.com'],
    ['configured@example.com'],
  );
  assert.deepEqual(pool.state.deliveries.map((delivery) => delivery.templateKey), [
    'vehicle_submitted', 'vehicle_submitted', 'vehicle_submitted',
  ]);
  assert.equal(pool.state.deliveries[0].eventType, 'vehicle_submitted');
  assert.ok(pool.state.deliveries.slice(1).every((delivery) => delivery.eventType === 'vehicle_submitted_action_required'));
});

const vehicleStatusEvents = [
  { status: 'PendingPlantDirectorApproval', eventType: 'vehicle_available', templateKey: 'vehicle_available', role: 'approver_doa' },
  { status: 'RejectedVehicleNotAvailable', eventType: 'vehicle_not_available', templateKey: 'vehicle_not_available' },
  { status: 'Approved', eventType: 'vehicle_approved', templateKey: 'vehicle_approved' },
  { status: 'RejectedPlantDirector', eventType: 'vehicle_rejected', templateKey: 'vehicle_rejected' },
];

for (const event of vehicleStatusEvents) {
  test(`Vehicle ${event.eventType} queues requester with the matching template`, async () => {
    const internal = event.role ? ['approver@example.com', 'APPROVER@example.com'] : [];
    const pool = createEmailPool({
      roleRecipients: { approver_doa: internal },
      ccRecipients: commonCc,
    });

    await enqueueVehicleStatusEmail(
      pool,
      { ...vehicleRequest, current_status_key: event.status },
      event.status,
      actorEmail,
    );

    const expectedTo = [requesterEmail, ...(event.role ? ['approver@example.com'] : [])];
    const expectedCc = event.role
      ? ['admin@example.com', 'configured@example.com', 'manager@example.com']
      : ['admin@example.com', 'configured@example.com', 'manager@example.com'];
    assertUniqueRecipients(pool.state.deliveries, requesterEmail, actorEmail, expectedTo, expectedCc);
    assert.ok(pool.state.deliveries.every((delivery) => delivery.templateKey === event.templateKey));
    assert.equal(pool.state.deliveries[0].eventType, event.eventType);
    if (event.role) {
      assert.equal(pool.state.deliveries[1].eventType, 'vehicle_available_action_required');
    }
  });
}

test('Extra Meal Submitted queues requester and meal admins once with deduplicated CC', async () => {
  const pool = createEmailPool({
    roleRecipients: {
      meal_admin: [requesterEmail.toUpperCase(), 'meal-admin@example.com', 'MEAL-ADMIN@example.com'],
    },
    ccRecipients: commonCc,
  });

  await enqueueMealRequestEmails(pool, [mealRequest], actorEmail, '2026-12-03T02:01:00.000Z');

  assertUniqueRecipients(
    pool.state.deliveries,
    requesterEmail,
    actorEmail,
    [requesterEmail, 'meal-admin@example.com'],
    ['admin@example.com', 'configured@example.com'],
  );
  assert.equal(pool.state.deliveries[0].templateKey, 'meal_submitted');
  assert.equal(pool.state.deliveries[1].eventType, 'meal_submitted_action_required');
});

for (const status of ['Approved', 'Rejected']) {
  test(`Extra Meal ${status} queues requester with the matching template`, async () => {
    const pool = createEmailPool({ ccRecipients: commonCc });
    const templateKey = status === 'Approved' ? 'meal_approved' : 'meal_rejected';

    await enqueueMealStatusEmail(
      pool,
      mealRequest.request_id,
      [{ ...mealRequest, current_status: status }],
      status,
      actorEmail,
      '2026-12-03T04:30:00.000Z',
    );

    assertUniqueRecipients(
      pool.state.deliveries,
      requesterEmail,
      actorEmail,
      [requesterEmail],
      ['admin@example.com', 'configured@example.com'],
    );
    assert.equal(pool.state.deliveries[0].eventType, templateKey);
    assert.equal(pool.state.deliveries[0].templateKey, templateKey);
    assert.deepEqual(pool.state.roleQueries, []);
  });
}

test('missing requester address is not sent and is recorded while valid internal routing can continue', async () => {
  const pool = createEmailPool({
    roleRecipients: { approver_doa: ['approver@example.com'] },
    ccRecipients: ['approver@example.com', 'configured@example.com'],
    requesterManagerEmail: null,
  });

  await enqueueVehicleStatusEmail(
    pool,
    { ...vehicleRequest, requester_email: '' },
    'PendingPlantDirectorApproval',
    actorEmail,
  );

  assert.deepEqual(pool.state.deliveries.map((delivery) => delivery.recipient), ['approver@example.com']);
  assert.deepEqual(pool.state.deliveries[0].cc, ['configured@example.com']);
  assert.match(pool.state.deliveries[0].warning, /Requester email is missing or invalid/);
  assert.equal(pool.state.audit[0].action, 'recipient_routing_warning');
  assert.match(pool.state.audit[0].details.warnings.join(' '), /Requester email is missing or invalid/);
});

test('inactive templates are skipped with an audit warning instead of silently dropping email', async () => {
  const pool = createEmailPool({ templatesActive: false });

  await enqueueVehicleStatusEmail(
    pool,
    vehicleRequest,
    'RejectedVehicleNotAvailable',
    actorEmail,
  );

  assert.deepEqual(pool.state.deliveries, []);
  assert.equal(pool.state.audit[0].action, 'recipient_routing_warning');
  assert.match(pool.state.audit[0].details.warnings.join(' '), /missing or disabled/);
});

test('invalid role and configured CC addresses are skipped and logged without blocking valid recipients', async () => {
  const pool = createEmailPool({
    roleRecipients: { approver_doa: ['bad-address', 'approver@example.com'] },
    ccRecipients: ['also-not-an-email'],
  });
  const originalWarn = console.warn;
  const roleWarnings = [];
  console.warn = (...args) => roleWarnings.push(args.join(' '));
  try {
    await enqueueVehicleStatusEmail(
      pool,
      vehicleRequest,
      'PendingPlantDirectorApproval',
      actorEmail,
    );
  } finally {
    console.warn = originalWarn;
  }

  assert.deepEqual(
    pool.state.deliveries.map((delivery) => delivery.recipient),
    [requesterEmail, 'approver@example.com'],
  );
  assert.ok(pool.state.deliveries.every((delivery) => !delivery.recipient.includes('bad-address')));
  assert.ok(pool.state.deliveries.every((delivery) => !delivery.cc.includes('also-not-an-email')));
  assert.match(roleWarnings.join(' '), /invalid approver_doa email recipient/);
  assert.match(pool.state.audit[0].details.warnings.join(' '), /configured CC email addresses were invalid/);
});

test('SMTP transport failures count toward the retry limit and concurrent workers claim a row once', async () => {
  let claimed = false;
  const state = {
    attemptCount: 0,
    status: 'Queued',
    lockedAt: null,
    errorMessage: null,
    attempts: [],
    claimCount: 0,
  };
  const delivery = {
    id: 1,
    attempt_count: 0,
    recipient: 'requester@example.com',
    cc: [],
    bcc: [],
    subject: 'Test',
    rendered_html: '<p>Test</p>',
  };
  const pool = {
    async query(sql, params = []) {
      const statement = sql.replace(/\s+/g, ' ').trim();
      if (statement.startsWith('WITH candidates AS')) {
        state.claimCount += 1;
        if (claimed) return { rows: [] };
        claimed = true;
        state.lockedAt = new Date();
        return { rows: [{ ...delivery, locked_at: state.lockedAt }] };
      }
      if (statement.startsWith('UPDATE email_deliveries SET attempt_count')) {
        state.attemptCount = params[1];
        return { rows: [] };
      }
      if (statement.startsWith('SELECT * FROM smtp_settings')) {
        return { rows: [{ enabled: false, maximum_retry_attempts: 1 }] };
      }
      if (statement.startsWith('UPDATE email_deliveries SET status = CASE')) {
        state.status = params[3] === null ? 'Failed' : 'Queued';
        state.errorMessage = params[1];
        state.lockedAt = null;
        return { rows: [] };
      }
      if (statement.startsWith('INSERT INTO email_delivery_attempts')) {
        state.attempts.push({ number: params[1], status: params[2], error: params[3] });
        return { rows: [] };
      }
      throw new Error(`Unexpected queue test query: ${statement}`);
    },
  };

  await Promise.all([processEmailQueue(pool), processEmailQueue(pool)]);

  assert.equal(state.claimCount, 2);
  assert.equal(state.attemptCount, 1);
  assert.equal(state.status, 'Failed');
  assert.equal(state.lockedAt, null);
  assert.equal(state.attempts.length, 1);
  assert.equal(state.attempts[0].number, 1);
  assert.match(state.errorMessage, /SMTP is not configured or disabled/);
});
