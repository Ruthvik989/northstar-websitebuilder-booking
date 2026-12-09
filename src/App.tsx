import { useEffect, useState } from 'react';
import { ArrowDown, ArrowUpRight } from 'lucide-react';
import Nav from './components/Nav';
import Hero from './components/Hero';
import BookingSection from './components/BookingSection';
import ProjectArtwork from './components/ProjectArtwork';
import Cursor from './components/Cursor';
import AdminPage from './pages/AdminPage';
import AccountPage from './pages/AccountPage';
import { isSupabaseConfigured } from './services/supabase';
import { listPublishedProjects, loadSiteSettings, type ProjectRecord } from './services/studioApi';

const defaultProjects = [
  { index: '01', name: 'Goodland Botanics', type: 'Brand & e-commerce', className: 'project-card--botanical', variant: 'botanical', mark: 'G', note: 'A slower kind of glow.' },
  { index: '02', name: 'Sunday House', type: 'Hospitality & editorial', className: 'project-card--house', variant: 'house', mark: 'SH', note: 'Room to exhale.' },
  { index: '03', name: 'Form / Field', type: 'Architecture & portfolio', className: 'project-card--form', variant: 'form', mark: 'F/F', note: 'Spaces that speak softly.' },
] as const;

const variants = ['botanical', 'house', 'form'] as const;
const cardClasses = ['project-card--botanical', 'project-card--house', 'project-card--form'] as const;

function mapProjects(rows: ProjectRecord[]) {
  return rows.map((project, index) => ({
    index: String(index + 1).padStart(2, '0'),
    name: project.title,
    type: project.category,
    className: cardClasses[index % cardClasses.length],
    variant: variants[index % variants.length],
    mark: project.title.split(/\s+/).map((part) => part[0]).join('').slice(0, 3).toUpperCase(),
    note: project.summary,
    imageUrl: project.image_url,
  }));
}

function PublicHome() {
  const [projects, setProjects] = useState<Array<(typeof defaultProjects)[number] | ReturnType<typeof mapProjects>[number]>>([...defaultProjects]);
  const [settings, setSettings] = useState<Record<string, string>>({});
  const [contentError, setContentError] = useState('');
  const [publicDataLoaded, setPublicDataLoaded] = useState(!isSupabaseConfigured);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let active = true;
    Promise.allSettled([listPublishedProjects(), loadSiteSettings()])
      .then(([projectResult, settingsResult]) => {
        if (!active) return;
        if (projectResult.status === 'fulfilled') {
          setProjects(mapProjects(projectResult.value));
          setPublicDataLoaded(true);
        }
        if (settingsResult.status === 'fulfilled') {
          setSettings(Object.fromEntries(Object.entries(settingsResult.value).map(([key, value]) => [key, String(value ?? '')])));
        }
        if (projectResult.status === 'rejected' || settingsResult.status === 'rejected') {
          setContentError('Studio updates are temporarily unavailable; showing the starter content where needed.');
        }
      });
    return () => { active = false; };
  }, []);

  const approachLines = (settings.approachHeading || 'You bring the\ngood idea.\nWe’ll make it\nfeel inevitable.').split(/\r?\n/);
  const approachParagraphs = (settings.approachCopy || 'We’re an independent web studio for founders, makers, and small teams ready to look like the real deal.\n\nFrom first sketch to final pixel, we pair clear strategy with thoughtful craft. No bloated process, no mystery hand-offs—just a close collaboration and a site that feels unmistakably yours.').split(/\n\s*\n/);

  return (
    <>
      <Nav />
      <main>
        <Hero headline={settings.heroHeadline || undefined} supportingCopy={settings.heroCopy || undefined} />

        <section className="work-section section-shell" id="work" aria-labelledby="work-heading">
          <div className="section-topline">
            <span className="eyebrow"><span className="status-dot" /> A FEW GOOD THINGS</span>
            <span className="section-count">{String(projects.length).padStart(2, '0')} SELECTED</span>
          </div>
          <div className="work-intro">
            <h2 id="work-heading">Small studio.<br /><em>Big-picture</em> thinking.</h2>
            <p>Distinctive digital homes for people doing things a little differently. A few projects we’re proud to put our name on.</p>
          </div>
          <div className="project-grid">
            {projects.map((project) => (
              <article className={`project-card ${project.className}`} key={project.index}>
                <div className="project-art" role="img" aria-label={`${project.name} project artwork`}>
                  {'imageUrl' in project && project.imageUrl
                    ? <img className="project-illustration" src={project.imageUrl} alt="" loading="lazy" />
                    : <ProjectArtwork variant={project.variant} />}
                  <span className="project-mark">{project.mark}</span>
                  <span className="project-note">{project.note || project.type}</span>
                  <span className="project-index">{project.index}</span>
                </div>
                <div className="project-caption">
                  <div><h3>{project.name}</h3><span>{project.type}</span></div>
                  <ArrowUpRight size={17} aria-hidden="true" />
                </div>
              </article>
            ))}
          </div>
          {publicDataLoaded && projects.length === 0 && <p className="work-footnote">The studio’s selected work is being updated.</p>}
          {contentError && <p className="work-footnote app-inline-error" role="status">{contentError}</p>}
        </section>

        <section className="approach-section" id="about" aria-labelledby="approach-heading">
          <div className="approach-inner section-shell">
            <span className="eyebrow"><span className="status-dot" /> GOOD WORK, GOOD PEOPLE</span>
            <div className="approach-layout">
              <h2 id="approach-heading">{approachLines.map((line, index) => (
                <span key={`${index}-${line}`}>{index > 0 && <br />}{index >= approachLines.length - 2 ? <em>{line}</em> : line}</span>
              ))}</h2>
              <div className="approach-copy">
                {approachParagraphs.map((paragraph, index) => <p className={index === 0 ? 'approach-lede' : undefined} key={index}>{paragraph}</p>)}
                <a className="text-link" href="#booking">A little more about us <ArrowUpRight size={15} /></a>
              </div>
            </div>
            <div className="approach-values">
              <div><span>01</span><strong>Clarity before clever</strong></div>
              <div><span>02</span><strong>Made for real humans</strong></div>
              <div><span>03</span><strong>Good things, together</strong></div>
            </div>
          </div>
        </section>

        <BookingSection />
      </main>

      <footer className="site-footer">
        <a className="wordmark footer-wordmark" href="#home"><span className="wordmark-star" aria-hidden="true">✳</span> northstar<span className="wordmark-studio">®</span></a>
        <span>Independent by nature. Thoughtful by design.</span>
        <nav className="footer-links" aria-label="Account links">
          <a href="/account">Client account</a>
          <a href="/admin">Studio admin</a>
          <a href="#home" className="back-top">Back to the top <ArrowDown size={14} className="back-top-icon" /></a>
        </nav>
        <small>© {new Date().getFullYear()} Northstar Studio. Replace with your studio details.</small>
      </footer>
      <Cursor />
    </>
  );
}

export default function App() {
  const route = window.location.pathname.replace(/\/+$/, '') || '/';
  if (route === '/admin') return <AdminPage />;
  if (route === '/account') return <AccountPage />;
  return <PublicHome />;
}
