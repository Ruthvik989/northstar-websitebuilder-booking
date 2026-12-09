import { useEffect, useState } from 'react';
import { ArrowUpRight, Menu, X } from 'lucide-react';

export default function Nav() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [time, setTime] = useState('');

  useEffect(() => {
    const updateTime = () => setTime(new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(new Date()));
    updateTime();
    const interval = window.setInterval(updateTime, 30_000);
    return () => window.clearInterval(interval);
  }, []);

  const closeMenu = () => setMenuOpen(false);

  return (
    <>
      <header className="site-header">
        <a className="wordmark" href="#home" aria-label="Northstar Studio home" onClick={closeMenu}>
          <span className="wordmark-star" aria-hidden="true">✳</span> northstar<span className="wordmark-studio">®</span>
        </a>
        <button className="menu-toggle" type="button" aria-expanded={menuOpen} aria-label={menuOpen ? 'Close navigation' : 'Open navigation'} onClick={() => setMenuOpen(!menuOpen)}>
          {menuOpen ? <X size={21} /> : <Menu size={21} />}
        </button>
        <nav className={`main-nav ${menuOpen ? 'is-open' : ''}`} aria-label="Main navigation">
          <a href="#work" onClick={closeMenu}>Selected work</a>
          <a href="#about" onClick={closeMenu}>Our approach</a>
          <a href="#booking" className="nav-cta" data-cursor="Book" onClick={closeMenu}>Start a project <ArrowUpRight size={14} /></a>
        </nav>
        <div className="nav-readout" aria-label={`Studio time ${time} India Standard Time`}>
          <span className="nav-live-dot" /> INDIA / IST <time>{time}</time>
        </div>
      </header>
      {menuOpen && <button className="menu-scrim" aria-label="Close navigation" onClick={closeMenu} />}
    </>
  );
}
