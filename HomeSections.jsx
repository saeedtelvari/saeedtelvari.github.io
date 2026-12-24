// HomeSections.jsx — the homepage below the hero: research, projects, publications, contact.
// Facts come from site-content.js, which the CV shares.

const { useState } = React;

// ---- copy helper (pure; tests/site-content.test.js evaluates this block)
const siteCopy = async (text, clipboard) => {
  try {
    if (!clipboard || !clipboard.writeText) return false;
    await clipboard.writeText(text);
    return true;
  } catch (error) {
    return false;
  }
};
// ---- end copy helper

// "Copied" / "Copy failed" for two seconds, announced politely.
const useCopyStatus = () => {
  const [status, setStatus] = useState({});
  const copy = async (key, text) => {
    const ok = await siteCopy(text, navigator.clipboard);
    setStatus(previous => ({ ...previous, [key]: ok ? 'Copied' : 'Copy failed' }));
    setTimeout(() => setStatus(previous => ({ ...previous, [key]: '' })), 2000);
  };
  return [status, copy];
};

const SiteSection = ({ id, title, children }) => (
  <section id={id} className="section-panel" aria-labelledby={`${id}-title`}>
    <div className="sheet">
      <h2 id={`${id}-title`} className="section-title">{title}</h2>
      {children}
    </div>
  </section>
);

const SITE_THEMES = ['CO₂ storage in depleted gas fields', 'Uncertainty at field scale', 'Machine learning for upscaling and digital rock'];

const ActivityList = ({ items = SITE_ACTIVITY, initial = 4 }) => {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? items : items.slice(0, initial);
  return (
    <div className="activity">
      <h3 className="activity__title">Recent</h3>
      <ol className="activity__list" id="activity-list">
        {shown.map(item => (
          <li key={`${item.month}-${item.title}`} className="activity__item">
            <time dateTime={item.month}>{item.date}</time>
            <h4>{item.title}</h4>
          </li>
        ))}
      </ol>
      {items.length > initial && (
        <button type="button" className="btn btn--quiet btn--small" aria-expanded={expanded} aria-controls="activity-list"
          onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Show more'}
        </button>
      )}
    </div>
  );
};

const ResearchSection = () => (
  <SiteSection id="research" title="Research">
    <div className="research">
      <div className="research__main">
        <p className="lead">
          I study how injected CO₂ moves through depleted gas reservoirs, and how to simulate it quickly at field scale.
        </p>
        <p>
          My main tool is the <a href="./ve-story.html">vertical-equilibrium (VE) model</a>. It turns a 3D reservoir into a fast 2D problem.
        </p>
        <ul className="themes">
          {SITE_THEMES.map(theme => <li key={theme}>{theme}</li>)}
        </ul>
      </div>
      <div className="research__aside"><ActivityList /></div>
    </div>
  </SiteSection>
);

const ProjectsSection = () => {
  // The first project is the main feature. Other projects with an image are features too; the rest are cards.
  const [feature, ...rest] = SITE_PROJECTS;
  const extras = rest.filter(project => project.image);
  const others = rest.filter(project => !project.image);
  return (
    <SiteSection id="projects" title="Projects">
      <article className="project-feature">
        <div className="project-feature__text">
          <h3>{feature.title}</h3>
          <p>{feature.body}</p>
          <p className="project-links">
            {feature.links.map((link, index) => (
              <a key={link.href} className={`btn ${index === 0 ? 'btn--primary' : 'btn--quiet'} btn--small`} href={link.href}>{link.label}</a>
            ))}
          </p>
        </div>
        <a className="project-feature__media" href={feature.links[0].href} aria-label={feature.links[0].label}>
          <img className="project-feature__shot" src={feature.image.src} width={feature.image.width} height={feature.image.height}
            alt={feature.image.alt} loading="lazy" decoding="async" />
        </a>
      </article>
      {extras.map(project => (
        <article key={project.id} className="project-feature project-feature--more">
          <div className="project-feature__text">
            <h3>{project.title}{project.meta && <span className="project__meta">{project.meta}</span>}</h3>
            <p>{project.body}</p>
            <p className="project-links">
              {project.links.map((link, index) => (
                <a key={link.href} className={`btn ${index === 0 ? 'btn--primary' : 'btn--quiet'} btn--small`} href={link.href}
                  {...(/^https?:/.test(link.href) ? { target: '_blank', rel: 'noreferrer' } : {})}>{link.label}</a>
              ))}
            </p>
          </div>
          <a className="project-feature__media" href={project.links[0].href} aria-label={project.links[0].label}>
            <img className="project-feature__shot" src={project.image.src} width={project.image.width} height={project.image.height}
              alt={project.image.alt} loading="lazy" decoding="async" />
          </a>
        </article>
      ))}
      <div className="project-list">
        {others.map(project => (
          <article key={project.id} className="project">
            <h3>{project.title}{project.meta && <span className="project__meta">{project.meta}</span>}</h3>
            <p>{project.body}</p>
          </article>
        ))}
      </div>
    </SiteSection>
  );
};

const SiteAuthors = ({ authors }) => (
  <p className="pub__authors">
    {authors.map((name, i) => (
      <React.Fragment key={name}>{i > 0 && ', '}{name === 'Telvari, S.' ? <strong>{name}</strong> : name}</React.Fragment>
    ))}
  </p>
);

const PublicationsSection = () => {
  const [status, copy] = useCopyStatus();
  return (
    <SiteSection id="publications" title="Publications">
      <ol className="pubs">
        {SITE_PUBLICATIONS.map(pub => (
          <li key={pub.id} id={`pub-${pub.id}`} className="pub">
            <span className="pub__year">{pub.year}</span>
            <div className="pub__body">
              <h3 className="pub__title"><a href={pub.url} target="_blank" rel="noreferrer">{pub.title}</a></h3>
              <SiteAuthors authors={pub.authors} />
              <p className="pub__venue"><span className="pub__status">{pub.status}</span>{pub.venue}</p>
              <div className="pub__actions">
                <a className="btn btn--quiet btn--small" href={pub.url} target="_blank" rel="noreferrer" aria-label={`DOI ${pub.doi}`} title={pub.doi}>
                  <Icon name="external" size={15} />DOI
                </a>
                <button type="button" className="btn btn--quiet btn--small" onClick={() => copy(pub.id, pub.bibtex)}
                  aria-label={`BibTeX: copy for ${pub.title}`}>
                  <Icon name={status[pub.id] === 'Copied' ? 'check' : 'copy'} size={15} />{status[pub.id] || 'BibTeX'}
                </button>
                <span className="visually-hidden" aria-live="polite">{status[pub.id] ? `${status[pub.id]}: BibTeX for ${pub.title}` : ''}</span>
              </div>
            </div>
          </li>
        ))}
      </ol>
      <p className="pubs__more">
        All papers: <a href={SITE_LINKS.scholar} target="_blank" rel="noreferrer">Google Scholar</a> and{' '}
        <a href={SITE_LINKS.orcid} target="_blank" rel="noreferrer">ORCID</a>.
      </p>
    </SiteSection>
  );
};

const SITE_CONTACT_PROFILES = [
  ['scholar', 'Google Scholar', SITE_LINKS.scholar],
  ['orcid', 'ORCID', SITE_LINKS.orcid],
  ['github', 'GitHub', SITE_LINKS.github],
  ['linkedin', 'LinkedIn', SITE_LINKS.linkedin],
];

const ContactSection = () => {
  const [status, copy] = useCopyStatus();
  return (
    <SiteSection id="contact" title="Contact">
      <div className="contact">
        <div className="contact__main">
          <p className="lead">Questions or ideas? Email me.</p>
          <div className="contact__email">
            <a href={`mailto:${SITE_LINKS.email}`}><Icon name="mail" size={18} />{SITE_LINKS.email}</a>
            <button type="button" className="btn btn--quiet btn--small" onClick={() => copy('email', SITE_LINKS.email)} aria-label="Copy email address">
              <Icon name={status.email === 'Copied' ? 'check' : 'copy'} size={15} />{status.email || 'Copy'}
            </button>
            <span className="visually-hidden" aria-live="polite">{status.email ? `${status.email}: email address` : ''}</span>
          </div>
          <p className="contact__cv"><a href="./cv.html">CV</a></p>
        </div>
        <ul className="contact__profiles">
          {SITE_CONTACT_PROFILES.map(([icon, label, href]) => (
            <li key={icon}>
              <a href={href} target="_blank" rel="noreferrer">
                <Icon name={icon} size={18} />
                <span><strong>{label}</strong></span>
              </a>
            </li>
          ))}
        </ul>
      </div>
    </SiteSection>
  );
};

Object.assign(window, { ResearchSection, ProjectsSection, PublicationsSection, ContactSection, ActivityList, siteCopy });
