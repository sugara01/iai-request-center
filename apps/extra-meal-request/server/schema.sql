CREATE SEQUENCE IF NOT EXISTS vehicle_request_number_seq START 100;
CREATE SEQUENCE IF NOT EXISTS meal_request_number_seq START 100;

CREATE TABLE IF NOT EXISTS admin_access (
  id BIGSERIAL PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  vehicle_admin BOOLEAN NOT NULL DEFAULT FALSE,
  meal_admin BOOLEAN NOT NULL DEFAULT FALSE,
  super_admin BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (email = LOWER(email))
);

CREATE TABLE IF NOT EXISTS users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  department TEXT,
  job_title TEXT,
  requester_manager TEXT,
  requester_manager_email TEXT,
  password_hash TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  must_change_password BOOLEAN NOT NULL DEFAULT TRUE,
  role TEXT NOT NULL DEFAULT 'User' CHECK (role IN ('User', 'ITAdmin', 'SuperAdmin')),
  vehicle_admin BOOLEAN NOT NULL DEFAULT FALSE,
  meal_admin BOOLEAN NOT NULL DEFAULT FALSE,
  approver_doa BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login TIMESTAMPTZ,
  password_changed_at TIMESTAMPTZ,
  login_count INTEGER NOT NULL DEFAULT 0,
  CHECK (email = LOWER(email))
);

ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS login_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS requester_manager VARCHAR(200);
ALTER TABLE users ADD COLUMN IF NOT EXISTS requester_manager_email VARCHAR(254);

CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_idx
  ON users (LOWER(username));

CREATE TABLE IF NOT EXISTS auth_sessions (
  id UUID PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at TIMESTAMPTZ NOT NULL,
  revoked_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS auth_sessions_user_active_idx
  ON auth_sessions (user_id, expires_at)
  WHERE revoked_at IS NULL;

CREATE TABLE IF NOT EXISTS user_notifications (
  id BIGSERIAL PRIMARY KEY,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_type TEXT NOT NULL CHECK (event_type IN (
    'request_assigned', 'request_submitted', 'request_approved', 'request_rejected',
    'vehicle_available', 'vehicle_not_available', 'password_changed', 'password_reset'
  )),
  related_entity_type TEXT,
  related_entity_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  read_at TIMESTAMPTZ
);

ALTER TABLE user_notifications ADD COLUMN IF NOT EXISTS metadata JSONB NOT NULL DEFAULT '{}'::JSONB;

DO $migration$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'user_notifications'::regclass
      AND conname = 'user_notifications_event_type_check'
      AND (
        POSITION('request_submitted' IN pg_get_constraintdef(oid)) = 0
        OR POSITION('password_changed' IN pg_get_constraintdef(oid)) = 0
        OR POSITION('vehicle_available' IN pg_get_constraintdef(oid)) = 0
        OR POSITION('vehicle_not_available' IN pg_get_constraintdef(oid)) = 0
      )
  ) THEN
    ALTER TABLE user_notifications
      DROP CONSTRAINT user_notifications_event_type_check;
  END IF;

  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'user_notifications'::regclass
      AND conname = 'user_notifications_event_type_check'
  ) THEN
    ALTER TABLE user_notifications
      ADD CONSTRAINT user_notifications_event_type_check
      CHECK (event_type IN (
        'request_assigned', 'request_submitted', 'request_approved', 'request_rejected',
        'vehicle_available', 'vehicle_not_available', 'password_changed', 'password_reset'
      ));
  END IF;
END
$migration$;

CREATE INDEX IF NOT EXISTS user_notifications_user_created_idx
  ON user_notifications (user_id, created_at DESC, id DESC);
CREATE INDEX IF NOT EXISTS user_notifications_user_unread_idx
  ON user_notifications (user_id)
  WHERE read_at IS NULL;
CREATE INDEX IF NOT EXISTS user_notifications_user_type_created_idx
  ON user_notifications (user_id, related_entity_type, created_at DESC, id DESC);

CREATE TABLE IF NOT EXISTS vehicle_requests (
  id BIGSERIAL PRIMARY KEY,
  request_number TEXT NOT NULL UNIQUE,
  requester_name TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  department_key TEXT NOT NULL,
  pickup_date DATE NOT NULL,
  pickup_time TEXT NOT NULL,
  pickup_point TEXT NOT NULL,
  destination_key TEXT NOT NULL,
  destination_other TEXT,
  purpose TEXT NOT NULL,
  requester_note TEXT,
  passenger_count INTEGER NOT NULL CHECK (passenger_count > 0),
  current_status_key TEXT NOT NULL DEFAULT 'Submitted',
  admin_decision_key TEXT,
  admin_note TEXT,
  director_decision_key TEXT,
  director_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_update TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (current_status_key IN (
    'Submitted', 'Approved', 'RejectedVehicleNotAvailable',
    'RejectedPlantDirector', 'PendingPlantDirectorApproval', 'Cancelled'
  ))
);

CREATE INDEX IF NOT EXISTS vehicle_requests_requester_created_idx
  ON vehicle_requests (LOWER(requester_email), created_at DESC);
CREATE INDEX IF NOT EXISTS vehicle_requests_status_idx
  ON vehicle_requests (current_status_key, created_at DESC);

CREATE TABLE IF NOT EXISTS meal_requests (
  id BIGSERIAL PRIMARY KEY,
  request_id TEXT NOT NULL,
  record_id TEXT NOT NULL UNIQUE,
  service_date DATE NOT NULL,
  requester_name TEXT NOT NULL,
  requester_email TEXT NOT NULL,
  department TEXT NOT NULL,
  purpose TEXT NOT NULL,
  start_date DATE NOT NULL,
  end_date DATE NOT NULL,
  duration_hours NUMERIC(6, 2),
  meal_category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  additional TEXT NOT NULL DEFAULT '',
  current_status TEXT NOT NULL DEFAULT 'Submitted'
    CHECK (current_status IN ('Submitted', 'Approved', 'Rejected', 'Cancelled')),
  approval_trigger BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (duration_hours IS NULL OR duration_hours > 0)
);

CREATE INDEX IF NOT EXISTS meal_requests_request_group_idx
  ON meal_requests (request_id, service_date);
CREATE INDEX IF NOT EXISTS meal_requests_requester_created_idx
  ON meal_requests (LOWER(requester_email), created_at DESC);

CREATE TABLE IF NOT EXISTS audit_log (
  id BIGSERIAL PRIMARY KEY,
  actor_email TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS smtp_settings (
  id SMALLINT PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  host TEXT,
  port INTEGER NOT NULL DEFAULT 25 CHECK (port BETWEEN 1 AND 65535),
  security TEXT NOT NULL DEFAULT 'None' CHECK (security IN ('None', 'STARTTLS', 'SSL/TLS')),
  authentication_required BOOLEAN NOT NULL DEFAULT FALSE,
  username TEXT,
  encrypted_password TEXT,
  password_iv TEXT,
  password_tag TEXT,
  sender_email TEXT,
  sender_name TEXT,
  reply_to TEXT,
  connection_timeout_ms INTEGER NOT NULL DEFAULT 10000 CHECK (connection_timeout_ms BETWEEN 1000 AND 120000),
  maximum_retry_attempts INTEGER NOT NULL DEFAULT 3 CHECK (maximum_retry_attempts BETWEEN 1 AND 5),
  last_test_status TEXT,
  last_test_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS email_templates (
  id BIGSERIAL PRIMARY KEY,
  module TEXT NOT NULL CHECK (module IN ('vehicle', 'meal', 'account')),
  event_key TEXT NOT NULL,
  template_key TEXT NOT NULL UNIQUE,
  template_name TEXT NOT NULL,
  subject_id TEXT NOT NULL,
  subject_en TEXT NOT NULL,
  body_id TEXT NOT NULL,
  body_en TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS email_templates_module_event_idx
  ON email_templates (module, event_key);

CREATE TABLE IF NOT EXISTS email_deliveries (
  id BIGSERIAL PRIMARY KEY,
  event_type TEXT NOT NULL,
  module TEXT NOT NULL,
  related_request_id TEXT,
  recipient TEXT NOT NULL,
  cc TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  bcc TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  subject TEXT NOT NULL,
  template_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued', 'Sent', 'Failed')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  rendered_html TEXT,
  smtp_response TEXT,
  error_message TEXT,
  idempotency_key TEXT NOT NULL,
  sent_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  next_attempt_at TIMESTAMPTZ,
  locked_at TIMESTAMPTZ,
  created_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE email_deliveries ADD COLUMN IF NOT EXISTS locked_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS email_deliveries_idempotency_recipient_idx
  ON email_deliveries (idempotency_key, recipient);
CREATE INDEX IF NOT EXISTS email_deliveries_status_attempt_idx
  ON email_deliveries (status, next_attempt_at, created_at);
CREATE INDEX IF NOT EXISTS email_deliveries_filters_idx
  ON email_deliveries (module, event_type, status, created_at DESC);

ALTER TABLE email_deliveries ADD COLUMN IF NOT EXISTS resolution_warning TEXT;

CREATE TABLE IF NOT EXISTS email_recipient_rules (
  id BIGSERIAL PRIMARY KEY,
  module TEXT NOT NULL UNIQUE CHECK (module IN ('vehicle', 'meal')),
  enabled BOOLEAN NOT NULL DEFAULT FALSE,
  include_requester_manager BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  updated_by TEXT
);

CREATE TABLE IF NOT EXISTS email_recipient_rule_users (
  rule_id BIGINT NOT NULL REFERENCES email_recipient_rules(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_by TEXT,
  PRIMARY KEY (rule_id, user_id)
);

INSERT INTO email_recipient_rules (module, enabled, include_requester_manager)
VALUES ('vehicle', FALSE, FALSE), ('meal', FALSE, FALSE)
ON CONFLICT (module) DO NOTHING;

CREATE TABLE IF NOT EXISTS email_delivery_attempts (
  id BIGSERIAL PRIMARY KEY,
  delivery_id BIGINT NOT NULL REFERENCES email_deliveries(id) ON DELETE CASCADE,
  attempt_number INTEGER NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('Queued', 'Sent', 'Failed')),
  smtp_response TEXT,
  error_message TEXT,
  attempted_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

INSERT INTO email_templates (
  module, event_key, template_key, template_name, subject_id, subject_en, body_id, body_en
) VALUES
  ('vehicle','submitted','vehicle_submitted','Vehicle Request Submitted',
   'Request Kendaraan {{request_id}} berhasil dikirim','Vehicle Request {{request_id}} submitted',
   '<table width="600" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,sans-serif"><tr><td style="padding:24px;border:1px solid #dfe3e8"><h1 style="margin:0 0 16px">IAI Request Center</h1><p>Request ID: <strong>{{request_id}}</strong></p><p>Status: <strong>{{current_status}}</strong></p><table width="100%" cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#dfe3e8"><tr><td>Nama pemohon</td><td>{{requester_name}}</td></tr><tr><td>Email</td><td>{{requester_email}}</td></tr><tr><td>Tujuan</td><td>{{destination}} {{destination_detail}}</td></tr><tr><td>Tanggal/Jam jemput</td><td>{{pickup_date}} {{pickup_time}}</td></tr><tr><td>Titik jemput</td><td>{{pickup_point}}</td></tr><tr><td>Keperluan</td><td>{{purpose}}</td></tr></table><p style="color:#667085;font-size:12px">Email ini dibuat otomatis oleh IAI Request Center. Jangan membalas email ini.</p></td></tr></table>',
   '<table width="600" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;font-family:Arial,sans-serif"><tr><td style="padding:24px;border:1px solid #dfe3e8"><h1 style="margin:0 0 16px">IAI Request Center</h1><p>Request ID: <strong>{{request_id}}</strong></p><p>Status: <strong>{{current_status}}</strong></p><table width="100%" cellpadding="8" cellspacing="0" border="1" style="border-collapse:collapse;border-color:#dfe3e8"><tr><td>Requester name</td><td>{{requester_name}}</td></tr><tr><td>Email</td><td>{{requester_email}}</td></tr><tr><td>Destination</td><td>{{destination}} {{destination_detail}}</td></tr><tr><td>Pickup date/time</td><td>{{pickup_date}} {{pickup_time}}</td></tr><tr><td>Pickup point</td><td>{{pickup_point}}</td></tr><tr><td>Purpose</td><td>{{purpose}}</td></tr></table><p style="color:#667085;font-size:12px">This email was generated automatically by IAI Request Center. Please do not reply.</p></td></tr></table>'),
  ('vehicle','available','vehicle_available','Vehicle Available',
   'Request Kendaraan {{request_id}} tersedia','Vehicle Request {{request_id}} available',
   '<h2>Request Kendaraan {{request_id}}</h2><p>Status: <strong>{{current_status}}</strong></p><p>Keputusan Admin Kendaraan: <strong>{{admin_decision}}</strong></p><p>Catatan Admin:</p><p>{{admin_notes}}</p>',
   '<h2>Vehicle Request {{request_id}}</h2><p>Status: <strong>{{current_status}}</strong></p><p>Vehicle Admin Decision: <strong>{{admin_decision}}</strong></p><p>Admin Notes:</p><p>{{admin_notes}}</p>'),
  ('vehicle','not_available','vehicle_not_available','Vehicle Not Available',
   'Request Kendaraan {{request_id}} tidak tersedia','Vehicle Request {{request_id}} not available',
   '<h2>Request Kendaraan {{request_id}}</h2><p>Status: <strong>{{current_status}}</strong></p><p>Keputusan Admin Kendaraan: <strong>{{admin_decision}}</strong></p><p>Catatan Admin:</p><p>{{admin_notes}}</p>',
   '<h2>Vehicle Request {{request_id}}</h2><p>Status: <strong>{{current_status}}</strong></p><p>Vehicle Admin Decision: <strong>{{admin_decision}}</strong></p><p>Admin Notes:</p><p>{{admin_notes}}</p>'),
  ('vehicle','approved','vehicle_approved','Vehicle Approved',
   'Request Kendaraan {{request_id}} disetujui','Vehicle Request {{request_id}} approved',
   '<h2>Request Kendaraan {{request_id}} disetujui</h2><p>Status: <strong>{{current_status}}</strong></p><p>Keputusan Plant Director: <strong>{{plant_director_decision}}</strong></p><p>Catatan:</p><p>{{plant_director_notes}}</p>',
   '<h2>Vehicle Request {{request_id}} approved</h2><p>Status: <strong>{{current_status}}</strong></p><p>Plant Director Decision: <strong>{{plant_director_decision}}</strong></p><p>Notes:</p><p>{{plant_director_notes}}</p>'),
  ('vehicle','rejected','vehicle_rejected','Vehicle Rejected',
   'Request Kendaraan {{request_id}} ditolak','Vehicle Request {{request_id}} rejected',
   '<h2>Request Kendaraan {{request_id}} ditolak</h2><p>Status: <strong>{{current_status}}</strong></p><p>Keputusan Plant Director: <strong>{{plant_director_decision}}</strong></p><p>Catatan:</p><p>{{plant_director_notes}}</p>',
   '<h2>Vehicle Request {{request_id}} rejected</h2><p>Status: <strong>{{current_status}}</strong></p><p>Plant Director Decision: <strong>{{plant_director_decision}}</strong></p><p>Notes:</p><p>{{plant_director_notes}}</p>'),
  ('meal','submitted','meal_submitted','Extra Meal Submitted',
   'Request Extra Meal {{request_id}} berhasil dikirim','Extra Meal Request {{request_id}} submitted',
   '<h2>IAI Request Center</h2><p>Request ID: <strong>{{request_id}}</strong></p><p>Status: <strong>{{current_status}}</strong></p><p>Pemohon: {{requester_name}}</p><p>Departemen: {{department}}</p><p>Periode: {{start_date}} - {{end_date}}</p><p>Kategori: {{meal_category}}</p><p>Jumlah: {{quantity}}</p><p>Tambahan: {{additional}}</p>',
   '<h2>IAI Request Center</h2><p>Request ID: <strong>{{request_id}}</strong></p><p>Status: <strong>{{current_status}}</strong></p><p>Requester: {{requester_name}}</p><p>Department: {{department}}</p><p>Period: {{start_date}} - {{end_date}}</p><p>Category: {{meal_category}}</p><p>Quantity: {{quantity}}</p><p>Additional: {{additional}}</p>'),
  ('meal','approved','meal_approved','Extra Meal Approved',
   'Request Extra Meal {{request_id}} disetujui','Extra Meal Request {{request_id}} approved',
   '<h2>Request Extra Meal {{request_id}} disetujui</h2><p>Status: <strong>{{current_status}}</strong></p>',
   '<h2>Extra Meal Request {{request_id}} approved</h2><p>Status: <strong>{{current_status}}</strong></p>'),
  ('meal','rejected','meal_rejected','Extra Meal Rejected',
   'Request Extra Meal {{request_id}} ditolak','Extra Meal Request {{request_id}} rejected',
   '<h2>Request Extra Meal {{request_id}} ditolak</h2><p>Status: <strong>{{current_status}}</strong></p>',
   '<h2>Extra Meal Request {{request_id}} rejected</h2><p>Status: <strong>{{current_status}}</strong></p>'),
  ('account','created','account_created','Account Created',
   'Akun IAI Request Center Anda telah dibuat','Your IAI Request Center account was created',
   '<h2>Halo {{display_name}}</h2><p>Akun Anda dengan email {{email}} telah dibuat. Status: {{account_status}}.</p>',
   '<h2>Hello {{display_name}}</h2><p>Your account for {{email}} was created. Status: {{account_status}}.</p>'),
  ('account','password_changed','password_changed','Password Changed',
   'Password Anda telah diubah','Your password was changed',
   '<h2>Password berhasil diubah</h2><p>{{display_name}}, password akun Anda berhasil diubah pada {{action_date}}. Jika Anda tidak melakukan perubahan ini, segera hubungi IT.</p>',
   '<h2>Password changed successfully</h2><p>{{display_name}}, your password was changed on {{action_date}}. If you did not initiate this change, contact IT immediately.</p>'),
  ('account','password_reset','password_reset','Password Reset',
   'Password Anda telah direset oleh administrator','Your password was reset by an administrator',
   '<h2>Password direset</h2><p>{{display_name}}, password Anda direset oleh administrator pada {{action_date}}. Silakan login dan ikuti proses wajib ganti password. Jika reset ini tidak diharapkan, hubungi IT.</p>',
   '<h2>Password reset</h2><p>{{display_name}}, your password was reset by an administrator on {{action_date}}. Sign in and follow the required password-change process. If this reset was unexpected, contact IT.</p>'),
  ('account','enabled','account_enabled','Account Enabled',
   'Akun IAI Request Center Anda diaktifkan','Your IAI Request Center account was enabled',
   '<h2>Akun diaktifkan</h2><p>Halo {{display_name}}, akun {{email}} telah diaktifkan pada {{action_date}}.</p>',
   '<h2>Account enabled</h2><p>Hello {{display_name}}, account {{email}} was enabled on {{action_date}}.</p>'),
  ('account','disabled','account_disabled','Account Disabled',
   'Akun IAI Request Center Anda dinonaktifkan','Your IAI Request Center account was disabled',
   '<h2>Akun dinonaktifkan</h2><p>Halo {{display_name}}, akun {{email}} telah dinonaktifkan pada {{action_date}}. Hubungi IT jika ini tidak diharapkan.</p>',
   '<h2>Account disabled</h2><p>Hello {{display_name}}, account {{email}} was disabled on {{action_date}}. Contact IT if this was unexpected.</p>')
ON CONFLICT (template_key) DO NOTHING;

INSERT INTO admin_access (email, vehicle_admin, meal_admin, super_admin)
VALUES
  ('riyan.sugara@ineos.com', TRUE, TRUE, TRUE),
  ('aris.kristanto@ineos.com', TRUE, FALSE, FALSE),
  ('defiani.defiani@ineos.com', FALSE, TRUE, FALSE),
  ('sri.aditia.demo@local.test', TRUE, TRUE, FALSE)
ON CONFLICT (email) DO NOTHING;

DELETE FROM user_notifications
WHERE related_entity_type = 'vehicle_request'
  AND related_entity_id IN ('RQ2611250001', 'RQ2611240002');

DELETE FROM user_notifications
WHERE related_entity_type = 'meal_request'
  AND related_entity_id = 'EMR-261125-01';

DELETE FROM audit_log
WHERE entity_type = 'vehicle_request'
  AND entity_id IN ('RQ2611250001', 'RQ2611240002');

DELETE FROM audit_log
WHERE entity_type = 'meal_request'
  AND entity_id = 'EMR-261125-01';

DELETE FROM meal_requests
WHERE request_id = 'EMR-261125-01'
  AND requester_email = 'ayu.lestari@example.com';

DELETE FROM vehicle_requests
WHERE request_number IN ('RQ2611250001', 'RQ2611240002')
  AND requester_email = 'ayu.lestari@example.com';
