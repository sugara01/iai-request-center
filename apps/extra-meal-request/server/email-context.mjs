const APPLICATION_NAME = 'IAI Request Center';

export function selectPrimaryMealRecord(records) {
  if (!records.length) throw new Error('Cannot build an Extra Meal email without request records.');
  return [...records].sort((left, right) => (
    String(left.service_date).localeCompare(String(right.service_date))
    || String(left.record_id).localeCompare(String(right.record_id))
  ))[0];
}

export function buildVehicleEmailContext(request, eventType) {
  return {
    request_id: request.request_number,
    requester_name: request.requester_name,
    requester_email: request.requester_email,
    current_status: request.current_status_key,
    created_date: request.created_at,
    updated_date: request.last_update,
    action_date: eventType === 'vehicle_submitted' ? request.created_at : request.last_update,
    application_name: APPLICATION_NAME,
    destination: request.destination_key,
    destination_detail: request.destination_other ?? '',
    pickup_date: request.pickup_date,
    pickup_time: request.pickup_time,
    pickup_point: request.pickup_point,
    purpose: request.purpose,
    admin_decision: request.admin_decision_key ?? '',
    admin_notes: request.admin_note ?? '',
    plant_director_decision: request.director_decision_key ?? '',
    plant_director_notes: request.director_note ?? '',
  };
}

export function buildMealEmailContext(records, actionDate) {
  const request = selectPrimaryMealRecord(records);
  return {
    request_id: request.request_id,
    requester_name: request.requester_name,
    requester_email: request.requester_email,
    current_status: request.current_status,
    created_date: request.created_at,
    updated_date: actionDate,
    action_date: actionDate,
    application_name: APPLICATION_NAME,
    service_date: request.service_date,
    department: request.department,
    start_date: request.start_date,
    end_date: request.end_date,
    duration_hours: request.duration_hours ?? '',
    meal_category: request.meal_category,
    quantity: request.quantity,
    additional: request.additional ?? '',
  };
}

export function buildAccountEmailContext(user, eventType) {
  const actionDate = eventType === 'created'
    ? user.created_at
    : eventType === 'password_changed' || eventType === 'password_reset'
      ? user.password_changed_at
      : user.updated_at;
  return {
    display_name: user.display_name,
    email: user.email,
    account_status: user.is_active
      ? eventType === 'enabled' ? 'Enabled' : 'Active'
      : 'Disabled',
    action_date: actionDate,
    application_name: APPLICATION_NAME,
  };
}
