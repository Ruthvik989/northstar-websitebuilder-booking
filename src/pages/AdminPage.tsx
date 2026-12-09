import { FormEvent, useCallback, useEffect, useState } from 'react';
import { ArrowLeft, ArrowUpRight, LogOut, RefreshCw, Save, Trash2 } from 'lucide-react';
import { useAuth, signOut } from '../auth/useAuth';
import SignInPanel from '../components/SignInPanel';
import { isSupabaseConfigured, supabaseConfigError } from '../services/supabase';
import {
  createQuotePaymentOrder,
  getOwnerBookings,
  listBookingPayments,
  listProjects,
  listServices,
  loadSiteSettings,
  removeProject,
  removeService,
  saveProject,
  saveService,
  saveSiteSettings,
  updateBookingLeadStatus,
  type BookingRecord,
  type PaymentOrderRecord,
  type ProjectRecord,
  type StudioService,
} from '../services/studioApi';

type DashboardTab = 'bookings' | 'services' | 'projects' | 'content';

const TABS: Array<{ id: DashboardTab; label: string }> = [
  { id: 'bookings', label: 'Bookings' },
  { id: 'services', label: 'Services & pricing' },
  { id: 'projects', label: 'Portfolio' },
  { id: 'content', label: 'Page copy' },
];

function formatSlot(value: string) {
  return new Intl.DateTimeFormat('en-IN', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
}

function formatAmount(amountPaise: number) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amountPaise / 100);
}

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

export default function AdminPage() {
  const { user, role, loading: authLoading, roleLoading, error: authError } = useAuth();
  const [activeTab, setActiveTab] = useState<DashboardTab>('bookings');
  const [bookings, setBookings] = useState<BookingRecord[]>([]);
  const [payments, setPayments] = useState<PaymentOrderRecord[]>([]);
  const [services, setServices] = useState<StudioService[]>([]);
  const [projects, setProjects] = useState<ProjectRecord[]>([]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [quoteAmounts, setQuoteAmounts] = useState<Record<string, string>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [dataLoading, setDataLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const refresh = useCallback(async () => {
    setDataLoading(true);
    setError('');
    try {
      const [bookingRows, serviceRows, projectRows, content] = await Promise.all([
        getOwnerBookings(),
        listServices(),
        listProjects(),
        loadSiteSettings(),
      ]);
      setBookings(bookingRows);
      setPayments(await listBookingPayments(bookingRows.map((booking) => booking.id)));
      setServices(serviceRows);
      setProjects(projectRows);
      setSettings(Object.fromEntries(Object.entries(content).map(([key, value]) => [key, String(value ?? '')])));
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not load studio data.');
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    if (role === 'owner') void refresh();
  }, [role, refresh]);

  const runMutation = async (action: () => Promise<void>, successMessage: string): Promise<boolean> => {
    setError('');
    setNotice('');
    try {
      await action();
      setNotice(successMessage);
      await refresh();
      return true;
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'The change could not be saved.');
      return false;
    }
  };

  const handleSignOut = async () => {
    setError('');
    try {
      await signOut();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not sign out.');
    }
  };

  const changeBookingStatus = (bookingId: string, status: BookingRecord['lead_status']) => {
    void runMutation(() => updateBookingLeadStatus(bookingId, status), 'Lead stage updated.');
  };

  const createPaymentLink = async (bookingId: string) => {
    const rupees = Number(quoteAmounts[bookingId]);
    if (!Number.isSafeInteger(rupees) || rupees <= 0) {
      setError('Enter a whole-rupee quote greater than zero.');
      return;
    }
    setError('');
    setNotice('');
    try {
      const result = await createQuotePaymentOrder(bookingId, rupees * 100);
      setNotice(`Quote order ${result.id} created. The customer can sign in to their client account with the booking email to pay.`);
      await refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'Could not create the payment link.');
    }
  };

  const normalizedSearch = searchQuery.trim().toLowerCase();
  const filteredBookings = normalizedSearch
    ? bookings.filter((booking) => [
      booking.name,
      booking.email,
      booking.company,
      booking.services.join(' '),
      booking.brief,
      booking.status,
      booking.lead_status,
    ].some((value) => value.toLowerCase().includes(normalizedSearch)))
    : bookings;

  if (!isSupabaseConfigured) {
    return <ApplicationFrame title="Studio console" subtitle="Manage the studio from one place."><p className="app-error" role="alert">{supabaseConfigError}</p></ApplicationFrame>;
  }
  if (authLoading || (user && roleLoading)) {
    return <ApplicationFrame title="Studio console" subtitle="Checking your access…"><p className="app-panel" role="status">Loading your secure studio workspace…</p></ApplicationFrame>;
  }
  if (!user) {
    return <ApplicationFrame title="Studio console" subtitle="A private workspace for the Northstar team.">{authError && <p className="app-error" role="alert">{authError}</p>}<SignInPanel title="Owner access." description="Enter the owner email to receive a secure sign-in link." returnPath="/admin" /></ApplicationFrame>;
  }
  if (role !== 'owner') {
    return (
      <ApplicationFrame title="Studio console" subtitle="This area is restricted to the studio owner.">
        <section className="app-panel">
          {authError && <p className="app-error" role="alert">{authError}</p>}
          <p className="app-error" role="alert">This account does not have studio-owner access.</p>
          <button className="back-button" type="button" onClick={handleSignOut}><LogOut size={15} /> Sign out</button>
        </section>
      </ApplicationFrame>
    );
  }

  return (
    <ApplicationFrame title="Studio console" subtitle={`Signed in as ${user.email ?? 'studio owner'}.`} tools={
      <>
        <button className="back-button" type="button" onClick={() => void refresh()} disabled={dataLoading}><RefreshCw size={14} /> Refresh</button>
        <button className="back-button" type="button" onClick={handleSignOut}><LogOut size={14} /> Sign out</button>
      </>
    }>
      <section className="app-panel dashboard-panel">
        <div className="dashboard-stats">
          <div><strong>{bookings.length}</strong><span>ALL BOOKINGS</span></div>
          <div><strong>{bookings.filter((booking) => booking.status === 'confirmed').length}</strong><span>CONFIRMED</span></div>
          <div><strong>{services.filter((service) => service.is_published).length}</strong><span>LIVE SERVICES</span></div>
          <div><strong>{projects.filter((project) => project.is_published).length}</strong><span>LIVE PROJECTS</span></div>
        </div>
        <div className="dashboard-tabs" role="group" aria-label="Studio management">
          {TABS.map((tab) => <button key={tab.id} type="button" aria-pressed={activeTab === tab.id} className={activeTab === tab.id ? 'active' : ''} onClick={() => setActiveTab(tab.id)}>{tab.label}</button>)}
        </div>
        {error && <p className="app-error" role="alert">{error}</p>}
        {notice && <p className="app-notice" role="status">{notice}</p>}
        {dataLoading ? <p role="status">Loading studio data…</p> : (
          <>
            {activeTab === 'bookings' && (
              <section className="dashboard-section" aria-label="Bookings">
                <label className="field dashboard-search">Search bookings
                  <input type="search" value={searchQuery} onChange={(event) => setSearchQuery(event.target.value)} placeholder="Name, email, service, or stage" />
                </label>
                {bookings.length === 0 ? <p className="app-empty-state">No bookings yet.</p> : filteredBookings.length === 0 ? <p className="app-empty-state">No bookings match that search.</p> : filteredBookings.map((booking) => {
                  const bookingPayment = payments.find((payment) => payment.booking_id === booking.id && (
                    ['created', 'authorized', 'paid'].includes(payment.status)
                    || (payment.status === 'creating' && Boolean(payment.razorpay_order_id))
                  ));
                  return (
                    <article className="admin-booking" key={booking.id}>
                      <div className="admin-booking-main">
                        <div className="admin-booking-heading">
                          <div><span className="app-record-label">{booking.status.replace(/_/g, ' ')} · {booking.lead_status}</span><h3>{booking.name}</h3></div>
                          <strong>{formatSlot(booking.slot_start)}</strong>
                        </div>
                        <p><a href={`mailto:${booking.email}`}>{booking.email}</a> · {booking.phone}</p>
                        <p>{booking.services.join(', ')} · {booking.preset_label || 'Budget not selected'} · {booking.timeline}</p>
                        <p className="admin-brief">{booking.brief}</p>
                        {booking.calendar_event_url && <a className="app-text-link" href={booking.calendar_event_url} target="_blank" rel="noopener noreferrer">Open calendar event <ArrowUpRight size={13} /></a>}
                        {payments.filter((payment) => payment.booking_id === booking.id).map((payment) => (
                          <p className="admin-payment-status" key={payment.id}>Quote: {formatAmount(payment.amount_paise)} · Payment {payment.status.replace(/_/g, ' ')}</p>
                        ))}
                      </div>
                      <div className="admin-booking-actions">
                        <label className="field">Lead stage
                          <select value={booking.lead_status} onChange={(event) => changeBookingStatus(booking.id, event.target.value as BookingRecord['lead_status'])}>
                            <option value="new">New</option><option value="contacted">Contacted</option><option value="qualified">Qualified</option><option value="quoted">Quoted</option><option value="won">Won</option><option value="lost">Lost</option>
                          </select>
                        </label>
                        <div className="quote-row">
                          <label className="field">Quote amount (₹)
                            <input type="number" min="1" step="1" inputMode="numeric" value={quoteAmounts[booking.id] ?? (bookingPayment ? String(bookingPayment.amount_paise / 100) : '')} onChange={(event) => setQuoteAmounts((current) => ({ ...current, [booking.id]: event.target.value }))} placeholder="e.g. 50000" disabled={Boolean(bookingPayment)} />
                          </label>
                          <button className="button button--dark" type="button" disabled={booking.status !== 'confirmed' || Boolean(bookingPayment)} onClick={() => void createPaymentLink(booking.id)}>{bookingPayment ? 'Quote order created' : 'Create quote order'}</button>
                        </div>
                        <p className="admin-quote-note">{bookingPayment ? `Quote ${formatAmount(bookingPayment.amount_paise)} · payment ${bookingPayment.status}.` : booking.status === 'confirmed' ? 'The customer can sign in with this booking email and pay from their account.' : 'Confirm the calendar booking before creating a quote order.'}</p>
                      </div>
                    </article>
                  );
                })}
              </section>
            )}
            {activeTab === 'services' && <ServicesEditor services={services} onSave={(service) => runMutation(() => saveService(service), 'Service saved.')} onDelete={(id) => runMutation(() => removeService(id), 'Service removed.')} />}
            {activeTab === 'projects' && <ProjectsEditor projects={projects} onSave={(project) => runMutation(() => saveProject(project), 'Portfolio item saved.')} onDelete={(id) => runMutation(() => removeProject(id), 'Portfolio item removed.')} />}
            {activeTab === 'content' && <ContentEditor settings={settings} onSave={(values) => runMutation(() => saveSiteSettings(values), 'Page copy saved.')} />}
          </>
        )}
      </section>
    </ApplicationFrame>
  );
}

function ApplicationFrame({ title, subtitle, tools, children }: { title: string; subtitle: string; tools?: React.ReactNode; children: React.ReactNode }) {
  return (
    <main className="application-page">
      <div className="application-shell">
        <a className="app-back-link" href="/"><ArrowLeft size={15} /> Northstar Studio</a>
        <header className="application-header app-header-row">
          <div><span className="eyebrow"><span className="status-dot" /> NORTHSTAR / OWNER</span><h1>{title}</h1><p>{subtitle}</p></div>
          {tools && <div className="app-header-tools">{tools}</div>}
        </header>
        {children}
      </div>
    </main>
  );
}

function ServicesEditor({ services, onSave, onDelete }: {
  services: StudioService[];
  onSave: (service: Partial<StudioService> & Pick<StudioService, 'name' | 'slug'>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = await onSave({ name: name.trim(), slug: slugify(name), description: description.trim(), price_min: priceMin ? Number(priceMin) : null, price_max: priceMax ? Number(priceMax) : null, currency: 'INR', is_published: true, sort_order: services.length });
    if (saved) {
      setName(''); setDescription(''); setPriceMin(''); setPriceMax('');
    }
  };
  return (
    <section className="dashboard-section" aria-label="Services and pricing">
      <form className="app-form editor-form" onSubmit={submit}>
        <h2>Add a service</h2>
        <label className="field">Name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label className="field">Description<input value={description} onChange={(event) => setDescription(event.target.value)} /></label>
        <div className="form-grid">
          <label className="field">Starting price (₹)<input type="number" min="0" step="1" value={priceMin} onChange={(event) => setPriceMin(event.target.value)} /></label>
          <label className="field">Maximum price (₹)<input type="number" min="0" step="1" value={priceMax} onChange={(event) => setPriceMax(event.target.value)} /></label>
        </div>
        <button className="button button--dark" type="submit"><Save size={14} /> Add service</button>
      </form>
      <div className="editor-list">
        {services.map((service) => <ServiceRow key={service.id} service={service} onSave={onSave} onDelete={onDelete} />)}
      </div>
    </section>
  );
}

function ServiceRow({ service, onSave, onDelete }: {
  service: StudioService;
  onSave: (service: Partial<StudioService> & Pick<StudioService, 'name' | 'slug'>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [name, setName] = useState(service.name);
  const [description, setDescription] = useState(service.description);
  const [priceMin, setPriceMin] = useState(service.price_min?.toString() ?? '');
  const [priceMax, setPriceMax] = useState(service.price_max?.toString() ?? '');
  const [published, setPublished] = useState(service.is_published);
  return (
    <form className="editor-row" onSubmit={(event) => {
      event.preventDefault();
      void onSave({ ...service, name: name.trim(), slug: service.slug || slugify(name), description: description.trim(), price_min: priceMin ? Number(priceMin) : null, price_max: priceMax ? Number(priceMax) : null, is_published: published });
    }}>
      <label className="field">Name<input required value={name} onChange={(event) => setName(event.target.value)} /></label>
      <label className="field">Description<input value={description} onChange={(event) => setDescription(event.target.value)} /></label>
      <div className="form-grid">
        <label className="field">From ₹<input type="number" min="0" step="1" value={priceMin} onChange={(event) => setPriceMin(event.target.value)} /></label>
        <label className="field">To ₹<input type="number" min="0" step="1" value={priceMax} onChange={(event) => setPriceMax(event.target.value)} /></label>
      </div>
      <label className="app-check"><input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} /> Published</label>
      <div className="app-row-actions"><button className="button button--dark" type="submit"><Save size={14} /> Save</button><button className="back-button" type="button" onClick={() => { if (window.confirm('Remove this service from the catalogue?')) void onDelete(service.id); }}><Trash2 size={14} /> Remove</button></div>
    </form>
  );
}

function ProjectsEditor({ projects, onSave, onDelete }: {
  projects: ProjectRecord[];
  onSave: (project: Partial<ProjectRecord> & Pick<ProjectRecord, 'title'>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [summary, setSummary] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const saved = await onSave({ title: title.trim(), category: category.trim(), summary: summary.trim(), image_url: imageUrl.trim() || null, is_published: true, sort_order: projects.length });
    if (saved) {
      setTitle(''); setCategory(''); setSummary(''); setImageUrl('');
    }
  };
  return (
    <section className="dashboard-section" aria-label="Portfolio management">
      <form className="app-form editor-form" onSubmit={submit}>
        <h2>Add a portfolio item</h2>
        <label className="field">Project name<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="field">Category<input value={category} onChange={(event) => setCategory(event.target.value)} /></label>
        <label className="field">Summary<textarea rows={3} value={summary} onChange={(event) => setSummary(event.target.value)} /></label>
        <label className="field">Image URL (optional)<input type="url" value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://…" /></label>
        <button className="button button--dark" type="submit"><Save size={14} /> Add portfolio item</button>
      </form>
      <div className="editor-list">
        {projects.map((project) => <ProjectRow key={project.id} project={project} onSave={onSave} onDelete={onDelete} />)}
      </div>
    </section>
  );
}

function ProjectRow({ project, onSave, onDelete }: {
  project: ProjectRecord;
  onSave: (project: Partial<ProjectRecord> & Pick<ProjectRecord, 'title'>) => Promise<boolean>;
  onDelete: (id: string) => Promise<boolean>;
}) {
  const [title, setTitle] = useState(project.title);
  const [category, setCategory] = useState(project.category);
  const [summary, setSummary] = useState(project.summary);
  const [imageUrl, setImageUrl] = useState(project.image_url ?? '');
  const [published, setPublished] = useState(project.is_published);
  return (
    <form className="editor-row" onSubmit={(event) => {
      event.preventDefault();
      void onSave({ ...project, title: title.trim(), category: category.trim(), summary: summary.trim(), image_url: imageUrl.trim() || null, is_published: published });
    }}>
      <label className="field">Project<input required value={title} onChange={(event) => setTitle(event.target.value)} /></label>
      <label className="field">Category<input value={category} onChange={(event) => setCategory(event.target.value)} /></label>
      <label className="field">Summary<textarea rows={2} value={summary} onChange={(event) => setSummary(event.target.value)} /></label>
      <label className="field">Image URL<input type="url" value={imageUrl} onChange={(event) => setImageUrl(event.target.value)} placeholder="https://…" /></label>
      <label className="app-check"><input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} /> Published</label>
      <div className="app-row-actions"><button className="button button--dark" type="submit"><Save size={14} /> Save</button><button className="back-button" type="button" onClick={() => { if (window.confirm('Remove this portfolio item?')) void onDelete(project.id); }}><Trash2 size={14} /> Remove</button></div>
    </form>
  );
}

function ContentEditor({ settings, onSave }: {
  settings: Record<string, string>;
  onSave: (settings: Record<string, string>) => Promise<boolean>;
}) {
  const [form, setForm] = useState({
    heroHeadline: settings.heroHeadline ?? '',
    heroCopy: settings.heroCopy ?? '',
    approachHeading: settings.approachHeading ?? '',
    approachCopy: settings.approachCopy ?? '',
  });
  const fields: Array<{ key: keyof typeof form; label: string; rows: number }> = [
    { key: 'heroHeadline', label: 'Hero headline', rows: 1 },
    { key: 'heroCopy', label: 'Hero supporting copy', rows: 3 },
    { key: 'approachHeading', label: 'Approach heading', rows: 2 },
    { key: 'approachCopy', label: 'Approach copy', rows: 5 },
  ];
  return (
    <form className="app-form editor-form" onSubmit={(event) => {
      event.preventDefault();
      void onSave(form);
    }}>
      <h2>Public page copy</h2>
      {fields.map((field) => <label className="field" key={field.key}>{field.label}<textarea rows={field.rows} value={form[field.key]} onChange={(event) => setForm((current) => ({ ...current, [field.key]: event.target.value }))} placeholder="Leave blank to keep the current starter copy." /></label>)}
      <button className="button button--dark" type="submit"><Save size={14} /> Save page copy</button>
    </form>
  );
}
