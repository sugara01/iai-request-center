import { useState, type FormEvent } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw, RotateCcw, Save, Send, ShieldCheck } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import { Textarea } from '@/components/ui/textarea';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog';
import { apiRequest } from '@/lib/api';
import { useLanguage } from '@/lib/localization';
import {
  useEmailTemplates,
  useRecipientRules,
  useRecipientUserSearch,
  useSaveRecipientRule,
  useSaveEmailTemplate,
  useSaveSmtpSettings,
  useSendTestEmail,
  useSmtpSettings,
  useTestSmtp,
  type EmailAuditItem,
  type EmailTemplate,
  type SmtpSettings,
  type RecipientRule,
} from '@/hooks/use-smtp-email';

const statusLabels = {
  id: {
    NotConfigured: 'Belum Dikonfigurasi', Disabled: 'Nonaktif', Configured: 'Terkonfigurasi',
    Connected: 'Terhubung', ConnectionFailed: 'Koneksi Gagal',
  },
  en: {
    NotConfigured: 'Not Configured', Disabled: 'Disabled', Configured: 'Configured',
    Connected: 'Connected', ConnectionFailed: 'Connection Failed',
  },
};

const statusBadgeClass: Record<SmtpSettings['status'], string> = {
  NotConfigured: 'border-slate-300 bg-slate-100 text-slate-700',
  Disabled: 'border-slate-300 bg-slate-100 text-slate-700',
  Configured: 'border-blue-200 bg-blue-50 text-blue-700',
  Connected: 'border-green-200 bg-green-50 text-green-700',
  ConnectionFailed: 'border-red-200 bg-red-50 text-red-700',
};

export default function SmtpEmailPage() {
  const { language, t } = useLanguage();
  const smtp = useSmtpSettings();
  const templates = useEmailTemplates();
  const recipientRules = useRecipientRules();

  return (
    <div className="p-6 lg:p-8">
      <header>
        <p className="text-sm text-muted-foreground">{t('Pengaturan')}</p>
        <h1 className="mt-1 text-2xl font-bold">{t('SMTP & Email')}</h1>
      </header>
      <Tabs defaultValue="smtp" className="mt-6">
        <TabsList>
          <TabsTrigger value="smtp">{t('Konfigurasi SMTP')}</TabsTrigger>
          <TabsTrigger value="templates">{t('Template Email')}</TabsTrigger>
          <TabsTrigger value="recipients">{t('Penerima Email')}</TabsTrigger>
          <TabsTrigger value="audit">{t('Audit Email')}</TabsTrigger>
        </TabsList>
        <TabsContent value="smtp" className="mt-4">
          <SmtpConfiguration data={smtp.data} loading={smtp.isPending} />
        </TabsContent>
        <TabsContent value="recipients" className="mt-4">
          {recipientRules.isPending ? <p className="text-sm text-muted-foreground">{t('Memuat penerima email...')}</p> : (
            <EmailRecipients rules={recipientRules.data ?? []} />
          )}
        </TabsContent>
        <TabsContent value="templates" className="mt-4">
          {templates.isPending ? <p className="text-sm text-muted-foreground">{t('Memuat template...')}</p> : (
            <TemplateEditor templates={templates.data ?? []} />
          )}
        </TabsContent>
        <TabsContent value="audit" className="mt-4">
          <EmailAudit />
        </TabsContent>
      </Tabs>
    </div>
  );
}

function SmtpConfiguration({ data, loading }: { data: SmtpSettings | undefined; loading: boolean }) {
  const { language, t } = useLanguage();
  const save = useSaveSmtpSettings();
  const testConnection = useTestSmtp();
  const sendTest = useSendTestEmail();
  const [draft, setDraft] = useState<SmtpSettings | null>(null);
  const [password, setPassword] = useState('');
  const [recipient, setRecipient] = useState('');
  const current = draft ?? data;

  if (loading || !current) return <p className="text-sm text-muted-foreground">{t('Memuat konfigurasi SMTP...')}</p>;

  const update = (patch: Partial<SmtpSettings>) => setDraft({ ...(draft ?? current), ...patch });
  const saveForm = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await save.mutateAsync({ ...current, password: password || undefined });
      setPassword('');
      setDraft(null);
      toast.success(t('Konfigurasi SMTP disimpan.'));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : t('Konfigurasi SMTP gagal disimpan.'));
    }
  };
  return (
    <form onSubmit={saveForm} className="grid gap-6">
      <div className="flex items-center justify-between gap-3">
        <Badge className={statusBadgeClass[current.status]}>{statusLabels[language][current.status]}</Badge>
        {current.passwordConfigured && <span className="text-sm text-muted-foreground">{t('Password dikonfigurasi')}: {t('Ya')}</span>}
      </div>
      <Card>
        <CardHeader><CardTitle>{t('Server SMTP')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="flex items-center gap-3 md:col-span-2">
            <Switch checked={current.enabled} onCheckedChange={(enabled) => update({ enabled })} />
            <Label>{t('Aktifkan SMTP')}</Label>
          </div>
          <div className="space-y-2"><Label htmlFor="smtp-host">{t('SMTP Host')}</Label><Input id="smtp-host" value={current.host} onChange={(event) => update({ host: event.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="smtp-port">{t('SMTP Port')}</Label><Input id="smtp-port" type="number" value={current.port} onChange={(event) => update({ port: Number(event.target.value) })} /></div>
          <div className="space-y-2">
            <Label>{t('Koneksi Keamanan')}</Label>
            <Select value={current.security} onValueChange={(security) => update({ security: security as SmtpSettings['security'] })}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem value="None">None</SelectItem><SelectItem value="STARTTLS">STARTTLS</SelectItem><SelectItem value="SSL/TLS">SSL/TLS</SelectItem></SelectContent>
            </Select>
          </div>
          <div className="flex items-center gap-3"><Switch checked={current.authenticationRequired} onCheckedChange={(authenticationRequired) => update({ authenticationRequired })} /><Label>{t('Autentikasi diperlukan')}</Label></div>
        </CardContent>
      </Card>
      {current.authenticationRequired && (
        <Card>
          <CardHeader><CardTitle>{t('Autentikasi')}</CardTitle></CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2"><Label htmlFor="smtp-user">{t('Username')}</Label><Input id="smtp-user" value={current.username} onChange={(event) => update({ username: event.target.value })} /></div>
            <div className="space-y-2"><Label htmlFor="smtp-password">{t('Password')}</Label><Input id="smtp-password" type="password" value={password} placeholder={current.passwordConfigured ? '••••••••' : ''} onChange={(event) => setPassword(event.target.value)} /></div>
          </CardContent>
        </Card>
      )}
      <Card>
        <CardHeader><CardTitle>{t('Identitas Pengirim')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="sender-email">{t('Email Pengirim')}</Label><Input id="sender-email" type="email" value={current.senderEmail} onChange={(event) => update({ senderEmail: event.target.value })} /></div>
          <div className="space-y-2"><Label htmlFor="sender-name">{t('Nama Tampilan Pengirim')}</Label><Input id="sender-name" value={current.senderName} onChange={(event) => update({ senderName: event.target.value })} /></div>
          <div className="space-y-2 md:col-span-2"><Label htmlFor="reply-to">{t('Email Reply-To')}</Label><Input id="reply-to" type="email" value={current.replyTo} onChange={(event) => update({ replyTo: event.target.value })} /></div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader><CardTitle>{t('Pengaturan Koneksi')}</CardTitle></CardHeader>
        <CardContent className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2"><Label htmlFor="timeout">{t('Timeout Koneksi (ms)')}</Label><Input id="timeout" type="number" value={current.connectionTimeoutMs} onChange={(event) => update({ connectionTimeoutMs: Number(event.target.value) })} /></div>
          <div className="space-y-2"><Label htmlFor="retry">{t('Jumlah Percobaan Ulang')}</Label><Input id="retry" type="number" value={current.maximumRetryAttempts} onChange={(event) => update({ maximumRetryAttempts: Number(event.target.value) })} /></div>
        </CardContent>
      </Card>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" disabled={save.isPending}><Save />{save.isPending ? t('Menyimpan...') : t('Simpan Konfigurasi')}</Button>
        <Button type="button" variant="outline" disabled={testConnection.isPending} onClick={async () => { try { await testConnection.mutateAsync(); toast.success(t('Koneksi SMTP berhasil.')); } catch (error) { toast.error(error instanceof Error ? error.message : t('Koneksi SMTP gagal.')); } }}><ShieldCheck />{t('Uji Koneksi')}</Button>
      </div>
      <Card>
        <CardHeader><CardTitle>{t('Kirim Email Tes')}</CardTitle></CardHeader>
        <CardContent className="flex flex-wrap items-end gap-3">
          <div className="min-w-72 flex-1 space-y-2"><Label htmlFor="test-recipient">{t('Email Penerima')}</Label><Input id="test-recipient" type="email" value={recipient} onChange={(event) => setRecipient(event.target.value)} /></div>
          <Button type="button" disabled={!recipient || sendTest.isPending} onClick={async () => { try { await sendTest.mutateAsync({ recipient, language }); toast.success(t('Email tes berhasil dikirim.')); } catch (error) { toast.error(error instanceof Error ? error.message : t('Email tes gagal dikirim.')); } }}><Send />{t('Kirim Email Tes')}</Button>
        </CardContent>
      </Card>
    </form>
  );
}

function EmailRecipients({ rules }: { rules: RecipientRule[] }) {
  const { t } = useLanguage();
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      {(['vehicle', 'meal'] as const).map((module) => (
        <RecipientRuleCard
          key={module}
          module={module}
          rule={rules.find((item) => item.module === module)}
        />
      ))}
    </div>
  );
}

function RecipientRuleCard({ module, rule }: { module: 'vehicle' | 'meal'; rule: RecipientRule | undefined }) {
  const { t } = useLanguage();
  const save = useSaveRecipientRule();
  const [enabled, setEnabled] = useState(rule?.enabled ?? false);
  const [includeManager, setIncludeManager] = useState(rule?.includeRequesterManager ?? false);
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<number[]>(rule?.fixedRecipients.map((recipient) => recipient.id) ?? []);
  const searchQuery = useRecipientUserSearch(search);
  const title = module === 'vehicle' ? t('Request Kendaraan') : t('Request Extra Meal');
  const disabledRecipients = rule?.fixedRecipients.filter((recipient) => !recipient.isActive) ?? [];

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between gap-3">
          <CardTitle>{title}</CardTitle>
          <div className="flex items-center gap-2">
            <Switch checked={enabled} onCheckedChange={setEnabled} aria-label={t('Aktifkan Pengiriman CC')} />
            <Label>{t('Aktifkan Pengiriman CC')}</Label>
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {disabledRecipients.length > 0 && (
          <div className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
            {t('Beberapa penerima CC telah dinonaktifkan dan tidak akan digunakan dalam pengiriman berikutnya.')}
          </div>
        )}
        <div className="space-y-2">
          <Label>{t('Penerima CC Tetap')}</Label>
          {rule?.fixedRecipients.length ? (
            <div className="flex flex-wrap gap-2">
              {rule.fixedRecipients.map((recipient) => selectedIds.includes(recipient.id) && (
                <div key={recipient.id} className="flex items-center gap-2 rounded-md border px-2 py-1 text-xs">
                  <span>{recipient.displayName} · {recipient.email}{!recipient.isActive ? ` · ${t('Nonaktif')}` : ''}</span>
                  <button
                    type="button"
                    className="text-muted-foreground hover:text-foreground"
                    aria-label={`${t('Hapus')} ${recipient.email}`}
                    onClick={() => setSelectedIds((current) => current.filter((id) => id !== recipient.id))}
                  >
                    ×
                  </button>
                </div>
              ))}
            </div>
          ) : null}
          <Input value={search} onChange={(event) => setSearch(event.target.value)} placeholder={t('Cari nama, username, email, atau departemen')} />
          <div className="max-h-48 overflow-y-auto rounded-md border">
            {(searchQuery.data ?? []).map((recipient) => (
              <label key={recipient.id} className="flex cursor-pointer items-start gap-3 border-b px-3 py-2 last:border-b-0">
                <input
                  type="checkbox"
                  className="mt-1"
                  checked={selectedIds.includes(recipient.id)}
                  onChange={(event) => setSelectedIds((current) => event.target.checked
                    ? [...current, recipient.id]
                    : current.filter((id) => id !== recipient.id))}
                />
                <span>
                  <span className="block text-sm font-medium">{recipient.displayName}</span>
                  <span className="block text-xs text-muted-foreground">{recipient.email}{recipient.department ? ` · ${recipient.department}` : ''}</span>
                </span>
              </label>
            ))}
            {!searchQuery.isPending && !(searchQuery.data ?? []).length && (
              <p className="p-3 text-sm text-muted-foreground">{t('Tidak ada pengguna aktif yang cocok.')}</p>
            )}
          </div>
          {!selectedIds.length && (
            <p className="text-sm text-muted-foreground">{t('Belum ada penerima CC yang dikonfigurasi')}</p>
          )}
        </div>
        {module === 'vehicle' && (
          <div className="flex items-center gap-2">
            <Switch checked={includeManager} onCheckedChange={setIncludeManager} />
            <Label>{t('Sertakan Manager Requester')}</Label>
          </div>
        )}
        <Button
          disabled={save.isPending}
          onClick={async () => {
            try {
              await save.mutateAsync({
                module,
                enabled,
                includeRequesterManager: includeManager,
                fixedUserIds: selectedIds,
              });
              toast.success(t('Konfigurasi penerima email disimpan.'));
            } catch (error) {
              toast.error(error instanceof Error ? error.message : t('Konfigurasi penerima email gagal disimpan.'));
            }
          }}
        >
          <Save />{save.isPending ? t('Menyimpan...') : t('Simpan')}
        </Button>
      </CardContent>
    </Card>
  );
}

const placeholdersByModule: Record<EmailTemplate['module'], string[]> = {
  vehicle: ['request_id','requester_name','requester_email','current_status','created_date','updated_date','action_date','application_name','destination','destination_detail','pickup_date','pickup_time','pickup_point','purpose','admin_decision','admin_notes','plant_director_decision','plant_director_notes'],
  meal: ['request_id','requester_name','requester_email','current_status','created_date','updated_date','action_date','application_name','service_date','department','start_date','end_date','duration_hours','meal_category','quantity','additional'],
  account: ['display_name','email','account_status','action_date','application_name'],
};

function TemplateEditor({ templates }: { templates: EmailTemplate[] }) {
  const { language, t } = useLanguage();
  const queryClient = useQueryClient();
  const save = useSaveEmailTemplate();
  const [selectedKey, setSelectedKey] = useState(templates[0]?.template_key ?? '');
  const selected = templates.find((item) => item.template_key === selectedKey) ?? templates[0];
  const [draft, setDraft] = useState<EmailTemplate | null>(null);
  const current = draft?.template_key === selected?.template_key ? draft : selected;

  if (!templates.length) return <Card><CardContent className="p-8 text-center text-sm text-muted-foreground">{t('Tidak ada template tersedia.')}</CardContent></Card>;
  const updateTemplate = (patch: Partial<EmailTemplate>) => current && setDraft({ ...current, ...patch });
  return (
    <div className="grid gap-4 lg:grid-cols-[260px_minmax(0,1fr)]">
      <Card>
        <CardHeader><CardTitle>{t('Template')}</CardTitle></CardHeader>
        <CardContent className="space-y-2">
          {templates.map((template) => (
            <button type="button" key={template.template_key} onClick={() => { setSelectedKey(template.template_key); setDraft(null); }} className={`w-full rounded-md border px-3 py-2 text-left text-sm ${selectedKey === template.template_key ? 'bg-accent font-medium' : 'hover:bg-muted'}`}>
              {template.template_name}
            </button>
          ))}
        </CardContent>
      </Card>
      {current && (
        <Card>
          <CardHeader><CardTitle>{current.template_name}</CardTitle></CardHeader>
          <CardContent className="grid gap-4">
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2"><Label>{t('Subjek')}: Bahasa Indonesia</Label><Input value={current.subject_id} onChange={(event) => updateTemplate({ subject_id: event.target.value })} /></div>
              <div className="space-y-2"><Label>{t('Subjek')}: English</Label><Input value={current.subject_en} onChange={(event) => updateTemplate({ subject_en: event.target.value })} /></div>
              <div className="space-y-2"><Label>HTML: Bahasa Indonesia</Label><Textarea className="min-h-64 font-mono text-xs" value={current.body_id} onChange={(event) => updateTemplate({ body_id: event.target.value })} /></div>
              <div className="space-y-2"><Label>HTML: English</Label><Textarea className="min-h-64 font-mono text-xs" value={current.body_en} onChange={(event) => updateTemplate({ body_en: event.target.value })} /></div>
            </div>
            <div className="rounded-lg border bg-muted/30 p-4">
              <p className="text-sm font-medium">{t('Referensi Placeholder')}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {placeholdersByModule[current.module].map((placeholder) => <code key={placeholder} className="rounded bg-background px-2 py-1 text-xs">{`{{${placeholder}}}`}</code>)}
              </div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button disabled={save.isPending} onClick={async () => { try { await save.mutateAsync({ templateKey: current.template_key, body: { subjectId: current.subject_id, subjectEn: current.subject_en, bodyId: current.body_id, bodyEn: current.body_en, isActive: current.is_active } }); setDraft(null); toast.success(t('Template email disimpan.')); } catch (error) { toast.error(error instanceof Error ? error.message : t('Template email gagal disimpan.')); } }}><Save />{t('Simpan Template')}</Button>
              <Button variant="outline" onClick={async () => { try { await apiRequest(`/email/templates/${encodeURIComponent(current.template_key)}/restore`, { method: 'POST' }); await queryClient.invalidateQueries({ queryKey: ['email-templates'] }); setDraft(null); toast.success(t('Template dipulihkan.')); } catch (error) { toast.error(error instanceof Error ? error.message : t('Template gagal dipulihkan.')); } }}><RotateCcw />{t('Pulihkan Template')}</Button>
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}

function EmailAudit() {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const [filters, setFilters] = useState({ search: '', status: '', module: '', recipient: '', requestId: '', dateFrom: '', dateTo: '' });
  const [page, setPage] = useState(1);
  const [detail, setDetail] = useState<(EmailAuditItem & { attempts?: unknown[]; smtp_response?: string; resolution_warning?: string | null }) | null>(null);
  const [retryId, setRetryId] = useState<number | null>(null);
  const query = useQuery({
    queryKey: ['email-audit', page, filters],
    queryFn: () => {
      const params = new URLSearchParams({ page: String(page), pageSize: '20' });
      Object.entries(filters).forEach(([key, value]) => { if (value) params.set(key === 'search' ? 'search' : key, value); });
      return apiRequest<{ items: EmailAuditItem[]; total: number; page: number; pageSize: number }>(`/email/audit?${params.toString()}`);
    },
  });
  const openDetail = async (id: number) => {
    try { setDetail(await apiRequest<(EmailAuditItem & { attempts?: unknown[]; smtp_response?: string; resolution_warning?: string | null })>(`/email/audit/${id}`)); }
    catch (error) { toast.error(error instanceof Error ? error.message : t('Detail audit gagal dimuat.')); }
  };
  const clear = () => { setFilters({ search: '', status: '', module: '', recipient: '', requestId: '', dateFrom: '', dateTo: '' }); setPage(1); };
  const statusClass = (status: EmailAuditItem['status']) => status === 'Sent'
    ? 'border-green-200 bg-green-50 text-green-700'
    : status === 'Failed'
      ? 'border-red-200 bg-red-50 text-red-700'
      : 'border-slate-300 bg-slate-100 text-slate-700';
  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="grid gap-3 pt-6 md:grid-cols-3 xl:grid-cols-6">
          <Input value={filters.search} onChange={(event) => setFilters({ ...filters, search: event.target.value })} placeholder={t('Cari penerima, subjek, atau ID request')} />
          <Input value={filters.recipient} onChange={(event) => setFilters({ ...filters, recipient: event.target.value })} placeholder={t('Penerima')} />
          <Input value={filters.requestId} onChange={(event) => setFilters({ ...filters, requestId: event.target.value })} placeholder={t('ID Request')} />
          <Select value={filters.module || 'all'} onValueChange={(module) => setFilters({ ...filters, module: module === 'all' ? '' : module })}><SelectTrigger><SelectValue placeholder={t('Modul')} /></SelectTrigger><SelectContent><SelectItem value="all">{t('Semua Modul')}</SelectItem><SelectItem value="vehicle">Vehicle</SelectItem><SelectItem value="meal">Extra Meal</SelectItem><SelectItem value="account">{t('Akun')}</SelectItem></SelectContent></Select>
          <Select value={filters.status || 'all'} onValueChange={(status) => setFilters({ ...filters, status: status === 'all' ? '' : status })}><SelectTrigger><SelectValue placeholder={t('Status')} /></SelectTrigger><SelectContent><SelectItem value="all">{t('Semua Status')}</SelectItem><SelectItem value="Queued">Queued</SelectItem><SelectItem value="Sent">Sent</SelectItem><SelectItem value="Failed">Failed</SelectItem></SelectContent></Select>
          <div className="flex gap-2"><Input type="date" value={filters.dateFrom} onChange={(event) => setFilters({ ...filters, dateFrom: event.target.value })} /><Input type="date" value={filters.dateTo} onChange={(event) => setFilters({ ...filters, dateTo: event.target.value })} /></div>
        </CardContent>
      </Card>
      <div className="flex gap-2">
        <Button variant="outline" onClick={() => query.refetch()}><RefreshCw />{t('Refresh')}</Button>
        <Button variant="ghost" onClick={clear}>{t('Hapus Filter')}</Button>
      </div>
      <Card>
        <CardContent className="overflow-x-auto p-0">
          {query.isPending ? <p className="p-8 text-sm text-muted-foreground">{t('Memuat audit email...')}</p> : (
            <table className="w-full text-sm">
              <thead><tr className="border-b text-left text-muted-foreground"><th className="p-3">{t('Tanggal/Waktu')}</th><th className="p-3">{t('Event')}</th><th className="p-3">{t('Modul')}</th><th className="p-3">{t('ID Request')}</th><th className="p-3">{t('Penerima')}</th><th className="p-3">{t('Subjek')}</th><th className="p-3">{t('Status')}</th><th className="p-3">{t('Percobaan')}</th><th className="p-3">{t('Aksi')}</th></tr></thead>
              <tbody>
                {(query.data?.items ?? []).map((item) => (
                  <tr key={item.id} className="border-b">
                    <td className="p-3">{new Date(item.created_at).toLocaleString()}</td><td className="p-3">{item.event_type}</td><td className="p-3">{item.module}</td><td className="p-3">{item.related_request_id ?? '-'}</td><td className="p-3">{item.recipient}</td><td className="max-w-64 truncate p-3">{item.subject}</td>
                    <td className="p-3"><Badge className={statusClass(item.status)}>{item.status}</Badge></td><td className="p-3">{item.attempt_count}</td>
                    <td className="p-3"><div className="flex gap-1"><Button variant="outline" size="sm" onClick={() => openDetail(item.id)}>{t('Lihat')}</Button>{item.status === 'Failed' && <Button variant="outline" size="sm" onClick={() => setRetryId(item.id)}><RotateCcw />{t('Ulangi')}</Button>}</div></td>
                  </tr>
                ))}
                {!query.data?.items?.length && <tr><td colSpan={9} className="p-8 text-center text-muted-foreground">{t('Tidak ada email yang tercatat atau sesuai filter.')}</td></tr>}
              </tbody>
            </table>
          )}
        </CardContent>
      </Card>
      <Dialog open={Boolean(detail)} onOpenChange={(open) => { if (!open) setDetail(null); }}>
        <DialogContent className="max-w-2xl">
          <DialogHeader><DialogTitle>{t('Detail Audit Email')}</DialogTitle><DialogDescription>{detail?.subject}</DialogDescription></DialogHeader>
          {detail && <div className="grid gap-2 text-sm md:grid-cols-2"><p><strong>{t('Tanggal/Waktu')}:</strong> {new Date(detail.created_at).toLocaleString()}</p><p><strong>{t('Event')}:</strong> {detail.event_type}</p><p><strong>{t('Modul')}:</strong> {detail.module}</p><p><strong>{t('ID Request')}:</strong> {detail.related_request_id ?? '-'}</p><p><strong>{t('Penerima')}:</strong> {detail.recipient}</p><p><strong>CC:</strong> {detail.cc?.length ? detail.cc.join(', ') : '-'}</p><p><strong>{t('Status')}:</strong> {detail.status}</p><p><strong>{t('Percobaan')}:</strong> {detail.attempt_count}</p><p><strong>Template:</strong> {detail.template_key}</p><p><strong>{t('Pesan Kesalahan')}:</strong> {detail.error_message ?? '-'}</p><p><strong>{t('Peringatan Resolusi')}:</strong> {detail.resolution_warning ?? '-'}</p></div>}
          <DialogFooter><Button variant="outline" onClick={() => setDetail(null)}>{t('Tutup')}</Button></DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog open={retryId !== null} onOpenChange={(open) => { if (!open) setRetryId(null); }}>
        <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>{t('Konfirmasi pengiriman ulang')}</AlertDialogTitle><AlertDialogDescription>{t('Email gagal akan dikirim ulang. Lakukan percobaan baru dan tetap mencatat riwayat sebelumnya.')}</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>{t('Batal')}</AlertDialogCancel><AlertDialogAction onClick={async () => { if (retryId === null) return; try { await apiRequest(`/email/audit/${retryId}/retry`, { method: 'POST' }); setRetryId(null); await queryClient.invalidateQueries({ queryKey: ['email-audit'] }); toast.success(t('Email dijadwalkan untuk dikirim ulang.')); } catch (error) { toast.error(error instanceof Error ? error.message : t('Pengiriman ulang gagal.')); } }}>{t('Ulangi')}</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
