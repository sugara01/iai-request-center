import { enqueueEmailBatch, getRoleRecipients } from './email.mjs';
import {
  buildMealEmailContext,
  buildVehicleEmailContext,
  selectPrimaryMealRecord,
} from './email-context.mjs';

export async function enqueueVehicleSubmittedEmail(pool, request, createdBy) {
  const internalRecipients = await getRoleRecipients(pool, 'vehicle_admin', request.requester_email);
  return enqueueEmailBatch(pool, {
    module: 'vehicle',
    relatedRequestId: request.request_number,
    values: buildVehicleEmailContext(request, 'vehicle_submitted'),
    createdBy,
    deliveries: [
      {
        eventType: 'vehicle_submitted',
        recipientType: 'requester',
        recipient: request.requester_email,
        templateKey: 'vehicle_submitted',
        idempotencyKey: `vehicle_submitted_${request.request_number}`,
      },
      ...internalRecipients.map((recipient) => ({
        eventType: 'vehicle_submitted_action_required',
        recipientType: 'internal',
        recipient,
        templateKey: 'vehicle_submitted',
        idempotencyKey: `vehicle_submitted_action_required_${request.request_number}`,
      })),
    ],
  });
}

export async function enqueueVehicleStatusEmail(pool, request, status, createdBy) {
  if (![
    'PendingPlantDirectorApproval',
    'RejectedVehicleNotAvailable',
    'Approved',
    'RejectedPlantDirector',
  ].includes(status)) return { queued: [], warnings: [] };

  const eventType = status === 'PendingPlantDirectorApproval'
    ? 'vehicle_available'
    : status === 'RejectedVehicleNotAvailable'
      ? 'vehicle_not_available'
      : status === 'Approved'
        ? 'vehicle_approved'
        : 'vehicle_rejected';
  const internalRecipients = status === 'PendingPlantDirectorApproval'
    ? await getRoleRecipients(pool, 'approver_doa', request.requester_email)
    : [];
  const deliveries = [{
    eventType,
    recipientType: 'requester',
    recipient: request.requester_email,
    templateKey: eventType,
    idempotencyKey: `${eventType}_${request.request_number}`,
  }];
  if (status === 'PendingPlantDirectorApproval') {
    deliveries.push(...internalRecipients.map((recipient) => ({
      eventType: 'vehicle_available_action_required',
      recipientType: 'internal',
      recipient,
      templateKey: eventType,
      idempotencyKey: `vehicle_available_action_required_${request.request_number}`,
    })));
  }
  return enqueueEmailBatch(pool, {
    module: 'vehicle',
    relatedRequestId: request.request_number,
    values: buildVehicleEmailContext(request, eventType),
    createdBy,
    deliveries,
  });
}

export async function enqueueMealRequestEmails(pool, records, createdBy, actionDate) {
  if (!records.length) return { queued: [], warnings: [] };
  const request = selectPrimaryMealRecord(records);
  const internalRecipients = await getRoleRecipients(pool, 'meal_admin', request.requester_email);
  return enqueueEmailBatch(pool, {
    module: 'meal',
    relatedRequestId: request.request_id,
    values: buildMealEmailContext(records, actionDate),
    createdBy,
    deliveries: [
      {
        eventType: 'meal_submitted',
        recipientType: 'requester',
        recipient: request.requester_email,
        templateKey: 'meal_submitted',
        idempotencyKey: `meal_submitted_${request.request_id}`,
      },
      ...internalRecipients.map((recipient) => ({
        eventType: 'meal_submitted_action_required',
        recipientType: 'internal',
        recipient,
        templateKey: 'meal_submitted',
        idempotencyKey: `meal_submitted_action_required_${request.request_id}`,
      })),
    ],
  });
}

export async function enqueueMealStatusEmail(pool, requestId, records, status, createdBy, actionDate) {
  if (!records.length || !['Approved', 'Rejected'].includes(status)) {
    return { queued: [], warnings: [] };
  }
  const request = selectPrimaryMealRecord(records);
  const templateKey = status === 'Approved' ? 'meal_approved' : 'meal_rejected';
  return enqueueEmailBatch(pool, {
    module: 'meal',
    relatedRequestId: requestId,
    values: buildMealEmailContext(records, actionDate),
    createdBy,
    deliveries: [{
      eventType: templateKey,
      recipientType: 'requester',
      recipient: request.requester_email,
      templateKey,
      idempotencyKey: `${templateKey}_${requestId}`,
    }],
  });
}
