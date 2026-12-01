import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiRequest } from '@/lib/api';

export type SmtpSettings = {
  enabled: boolean;
  host: string;
  port: number;
  security: 'None' | 'STARTTLS' | 'SSL/TLS';
  authenticationRequired: boolean;
  username: string;
  passwordConfigured: boolean;
  senderEmail: string;
  senderName: string;
  replyTo: string;
  connectionTimeoutMs: number;
  maximumRetryAttempts: number;
  status: 'NotConfigured' | 'Disabled' | 'Configured' | 'Connected' | 'ConnectionFailed';
  lastTestStatus: string | null;
  lastTestAt: string | null;
};

export type EmailTemplate = {
  id: number;
  module: 'vehicle' | 'meal' | 'account';
  event_key: string;
  template_key: string;
  template_name: string;
  subject_id: string;
  subject_en: string;
  body_id: string;
  body_en: string;
  is_active: boolean;
  version: number;
  updated_at: string;
};

export type EmailAuditItem = {
  id: number;
  event_type: string;
  module: string;
  related_request_id: string | null;
  recipient: string;
  cc: string[];
  bcc: string[];
  subject: string;
  template_key: string;
  status: 'Queued' | 'Sent' | 'Failed';
  attempt_count: number;
  sent_at: string | null;
  failed_at: string | null;
  error_message: string | null;
  created_at: string;
};

export type RecipientUser = {
  id: number;
  username: string;
  email: string;
  displayName: string;
  department: string | null;
  isActive: boolean;
};

export type RecipientRule = {
  module: 'vehicle' | 'meal';
  enabled: boolean;
  includeRequesterManager: boolean;
  updatedAt: string;
  updatedBy: string | null;
  fixedRecipients: RecipientUser[];
};

export function useSmtpSettings() {
  return useQuery({
    queryKey: ['email-smtp'],
    queryFn: () => apiRequest<SmtpSettings>('/email/smtp'),
  });
}

export function useEmailTemplates() {
  return useQuery({
    queryKey: ['email-templates'],
    queryFn: () => apiRequest<EmailTemplate[]>('/email/templates'),
  });
}

export function useSaveSmtpSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (settings: Partial<SmtpSettings> & { password?: string }) =>
      apiRequest<SmtpSettings>('/email/smtp', { method: 'PUT', body: JSON.stringify(settings) }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['email-smtp'] }),
  });
}

export function useSaveEmailTemplate() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ templateKey, body }: { templateKey: string; body: Record<string, unknown> }) =>
      apiRequest<EmailTemplate>(`/email/templates/${encodeURIComponent(templateKey)}`, {
        method: 'PUT',
        body: JSON.stringify(body),
      }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['email-templates'] }),
  });
}

export function useTestSmtp() {
  return useMutation({
    mutationFn: () => apiRequest<{ success: boolean }>('/email/smtp/test', { method: 'POST' }),
  });
}

export function useSendTestEmail() {
  return useMutation({
    mutationFn: (body: { recipient: string; language: 'id' | 'en' }) =>
      apiRequest<{ success: boolean }>('/email/test', { method: 'POST', body: JSON.stringify(body) }),
  });
}

export function useRecipientRules() {
  return useQuery({
    queryKey: ['email-recipient-rules'],
    queryFn: () => apiRequest<RecipientRule[]>('/email/recipient-rules'),
  });
}

export function useRecipientUserSearch(query: string) {
  return useQuery({
    queryKey: ['email-recipient-users', query],
    queryFn: () => apiRequest<RecipientUser[]>(
      `/email/recipient-users/search?q=${encodeURIComponent(query)}`,
    ),
  });
}

export function useSaveRecipientRule() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ module, enabled, includeRequesterManager, fixedUserIds }: {
      module: 'vehicle' | 'meal';
      enabled: boolean;
      includeRequesterManager: boolean;
      fixedUserIds: number[];
    }) => apiRequest<Record<string, unknown>>(`/email/recipient-rules/${module}`, {
      method: 'PUT',
      body: JSON.stringify({ enabled, includeRequesterManager, fixedUserIds }),
    }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['email-recipient-rules'] }),
  });
}
