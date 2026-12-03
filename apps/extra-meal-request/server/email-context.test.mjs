import assert from 'node:assert/strict';
import test from 'node:test';
import { renderTemplate } from './email.mjs';
import {
  buildAccountEmailContext,
  buildMealEmailContext,
  buildVehicleEmailContext,
  selectPrimaryMealRecord,
} from './email-context.mjs';

const vehiclePlaceholders = [
  'request_id', 'requester_name', 'requester_email', 'current_status', 'created_date',
  'updated_date', 'action_date', 'application_name', 'destination', 'destination_detail',
  'pickup_date', 'pickup_time', 'pickup_point', 'purpose', 'admin_decision', 'admin_notes',
  'plant_director_decision', 'plant_director_notes',
];

const mealPlaceholders = [
  'request_id', 'requester_name', 'requester_email', 'current_status', 'created_date',
  'updated_date', 'action_date', 'application_name', 'service_date', 'department',
  'start_date', 'end_date', 'duration_hours', 'meal_category', 'quantity', 'additional',
];

const accountPlaceholders = [
  'display_name', 'email', 'account_status', 'action_date', 'application_name',
];

function assertRenderedForAllTemplateFields(values, placeholders) {
  const placeholderText = placeholders.map((key) => `{{${key}}}`).join('|');
  const template = {
    subject_id: placeholderText,
    subject_en: placeholderText,
    body_id: `<p>${placeholderText}</p>`,
    body_en: `<p>${placeholderText}</p>`,
  };
  const expected = placeholders.map((key) => String(values[key] ?? '')).join('|');

  for (const language of ['id', 'en']) {
    const rendered = renderTemplate(template, values, language);
    assert.equal(rendered.subject, expected);
    assert.equal(rendered.html, `<p>${expected}</p>`);
  }
}

const vehicleRequest = {
  request_number: 'RQ2612030102',
  requester_name: 'Riyan Sugara',
  requester_email: 'riyan@example.com',
  department_key: 'Operations',
  pickup_date: '2026-12-04',
  pickup_time: '09:30',
  pickup_point: 'Main Gate',
  destination_key: 'Plant A',
  destination_other: 'North entrance',
  purpose: 'Site inspection',
  passenger_count: 2,
  current_status_key: 'Submitted',
  admin_decision_key: null,
  admin_note: null,
  director_decision_key: null,
  director_note: null,
  created_at: '2026-12-03T02:00:00.000Z',
  last_update: '2026-12-03T02:00:00.000Z',
};

const vehicleEvents = [
  { eventType: 'vehicle_submitted', status: 'Submitted', actionDate: vehicleRequest.created_at },
  { eventType: 'vehicle_available', status: 'PendingPlantDirectorApproval', adminDecision: 'Available' },
  { eventType: 'vehicle_not_available', status: 'RejectedVehicleNotAvailable', adminDecision: 'NotAvailable' },
  { eventType: 'vehicle_approved', status: 'Approved', adminDecision: 'Available', directorDecision: 'Approved' },
  { eventType: 'vehicle_rejected', status: 'RejectedPlantDirector', adminDecision: 'Available', directorDecision: 'Rejected' },
];

for (const event of vehicleEvents) {
  test(`vehicle ${event.eventType} context maps every vehicle placeholder`, () => {
    const request = {
      ...vehicleRequest,
      current_status_key: event.status,
      admin_decision_key: event.adminDecision ?? null,
      admin_note: event.adminDecision ? 'Availability checked' : null,
      director_decision_key: event.directorDecision ?? null,
      director_note: event.directorDecision ? 'Director reviewed' : null,
      last_update: '2026-12-03T03:15:00.000Z',
    };
    const values = buildVehicleEmailContext(request, event.eventType);

    assert.deepEqual(values, {
      request_id: request.request_number,
      requester_name: request.requester_name,
      requester_email: request.requester_email,
      current_status: request.current_status_key,
      created_date: request.created_at,
      updated_date: request.last_update,
      action_date: event.actionDate ?? request.last_update,
      application_name: 'IAI Request Center',
      destination: request.destination_key,
      destination_detail: request.destination_other,
      pickup_date: request.pickup_date,
      pickup_time: request.pickup_time,
      pickup_point: request.pickup_point,
      purpose: request.purpose,
      admin_decision: request.admin_decision_key ?? '',
      admin_notes: request.admin_note ?? '',
      plant_director_decision: request.director_decision_key ?? '',
      plant_director_notes: request.director_note ?? '',
    });
    assertRenderedForAllTemplateFields(values, vehiclePlaceholders);
  });
}

const mealRequest = {
  request_id: 'EMR-261203-10',
  record_id: 'EMR-261203-10-20261204',
  service_date: '2026-12-04',
  requester_name: 'Ayu Lestari',
  requester_email: 'ayu@example.com',
  department: 'Operations',
  purpose: 'Extended maintenance',
  start_date: '2026-12-04',
  end_date: '2026-12-04',
  duration_hours: 3.5,
  meal_category: 'Dinner',
  quantity: 4,
  additional: 'Vegetarian option',
  current_status: 'Submitted',
  approval_trigger: true,
  created_at: '2026-12-03T02:00:00.000Z',
};

for (const status of ['Submitted', 'Approved', 'Rejected']) {
  test(`extra meal ${status.toLowerCase()} context maps every meal placeholder`, () => {
    const actionDate = status === 'Submitted'
      ? '2026-12-03T02:01:00.000Z'
      : '2026-12-03T04:30:00.000Z';
    const request = { ...mealRequest, current_status: status };
    const values = buildMealEmailContext([request], actionDate);

    assert.deepEqual(values, {
      request_id: request.request_id,
      requester_name: request.requester_name,
      requester_email: request.requester_email,
      current_status: request.current_status,
      created_date: request.created_at,
      updated_date: actionDate,
      action_date: actionDate,
      application_name: 'IAI Request Center',
      service_date: request.service_date,
      department: request.department,
      start_date: request.start_date,
      end_date: request.end_date,
      duration_hours: request.duration_hours,
      meal_category: request.meal_category,
      quantity: request.quantity,
      additional: request.additional,
    });
    assertRenderedForAllTemplateFields(values, mealPlaceholders);
  });
}

test('extra meal group context uses its earliest service-date record consistently', () => {
  const laterRecord = {
    ...mealRequest,
    record_id: 'EMR-261203-10-20261205',
    service_date: '2026-12-05',
    quantity: 6,
  };
  const values = buildMealEmailContext([laterRecord, mealRequest], '2026-12-03T04:30:00.000Z');

  assert.equal(values.service_date, mealRequest.service_date);
  assert.equal(values.quantity, mealRequest.quantity);
  assert.equal(selectPrimaryMealRecord([laterRecord, mealRequest]), mealRequest);
});

const account = {
  display_name: 'Ayu Lestari',
  email: 'ayu@example.com',
  is_active: true,
  created_at: '2026-12-01T01:00:00.000Z',
  updated_at: '2026-12-03T03:00:00.000Z',
  password_changed_at: '2026-12-03T02:30:00.000Z',
};

for (const eventType of ['created', 'enabled', 'disabled', 'password_changed', 'password_reset']) {
  test(`account ${eventType} context maps every account placeholder`, () => {
    const user = { ...account, is_active: eventType !== 'disabled' };
    const values = buildAccountEmailContext(user, eventType);
    const expectedActionDate = eventType === 'created'
      ? user.created_at
      : eventType === 'password_changed' || eventType === 'password_reset'
        ? user.password_changed_at
        : user.updated_at;

    assert.deepEqual(values, {
      display_name: user.display_name,
      email: user.email,
      account_status: user.is_active
        ? eventType === 'enabled' ? 'Enabled' : 'Active'
        : 'Disabled',
      action_date: expectedActionDate,
      application_name: 'IAI Request Center',
    });
    assertRenderedForAllTemplateFields(values, accountPlaceholders);
  });
}
