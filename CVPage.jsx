// CVPage.jsx — the curriculum vitae: a sea head and four sheets over the rock on screen, black on white in print.
// Facts come from site-content.js, which the homepage shares.

const CVSection = ({ id, title, children }) => (
  <section className="cv-section" aria-labelledby={`cv-${id}`}>
    <h2 id={`cv-${id}`}>{title}</h2>
    {children}
  </section>
);

const CVRows = ({ items }) => (
  <div className="cv-rows">
    {items.map(item => (
      <div key={`${item.date}-${item.title}`} className="cv-row">
        <span className="cv-date">{item.date}</span>
        <div className="cv-entry">
          <h3>{item.title}</h3>
          {item.place && <p className="cv-place">{item.place}</p>}
          {(item.details || []).map(detail => <p key={detail} className="cv-detail">{detail}</p>)}
        </div>
      </div>
    ))}
  </div>
);

const CVPublications = () => (
  <div className="cv-rows">
    {SITE_PUBLICATIONS.map(pub => (
      <div key={pub.id} className="cv-row">
        <span className="cv-date">{pub.year}</span>
        <div className="cv-entry">
          <h3><a href={pub.url}>{pub.title}</a></h3>
          <p className="cv-place">
            {pub.authors.map((name, i) => (
              <React.Fragment key={name}>{i > 0 && ', '}{name === 'Telvari, S.' ? <strong>{name}</strong> : name}</React.Fragment>
            ))}
          </p>
          <p className="cv-detail">{pub.venue}. DOI <a href={pub.url}>{pub.doi}</a></p>
        </div>
      </div>
    ))}
  </div>
);

// The head of the page: a low horizon with a wind farm, the water and the seabed. It is one still drawing.
const CV_TURBINES = [[0, 1], [58, .8], [104, .92], [168, .7], [214, .84], [262, .62]];
const CVSea = () => (
  <div className="cv-sea" aria-hidden="true">
    <svg className="cv-sea__farm" viewBox="0 0 290 60" width="290" height="60">
      {CV_TURBINES.map(([x, size], i) => (
        <path key={x} transform={`translate(${x + 14} 60) scale(${size})`} fill="none" stroke="currentColor" strokeWidth="1.3" strokeLinecap="round"
          d={`M0 0V-34M0 -34${[0, 120, 240].map(turn => { const a = (turn + i * 37) * Math.PI / 180; return `L${(15 * Math.sin(a)).toFixed(1)} ${(-34 - 15 * Math.cos(a)).toFixed(1)}M0 -34`; }).join('')}`} />
      ))}
    </svg>
    <svg className="cv-sea__water" viewBox="0 0 1440 300" preserveAspectRatio="none">
      <defs>
        <linearGradient id="cv-water" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#2f6f93" /><stop offset=".3" stopColor="#1f5073" /><stop offset="1" stopColor="#12304a" />
        </linearGradient>
        <linearGradient id="cv-ray" x1="0" y1="0" x2="0" y2="1">
          <stop stopColor="#bfe3f2" stopOpacity=".09" /><stop offset="1" stopColor="#bfe3f2" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d="M0 9C120 2 210 15 340 8S560 3 700 9s230 4 360-1 240 6 380 1V300H0Z" fill="url(#cv-water)" />
      <path d="M190 10H300L170 300H-40ZM620 10H690L600 300H430ZM1010 10H1150L1130 300H890ZM1300 10H1350L1420 300H1290Z" fill="url(#cv-ray)" />
      <path d="M0 9C120 2 210 15 340 8S560 3 700 9s230 4 360-1 240 6 380 1" fill="none" stroke="#d6eef7" strokeOpacity=".55" strokeWidth="1.4" vectorEffect="non-scaling-stroke" />
      <path d="M0 24C150 18 260 30 420 23S760 19 900 25s330-6 540 0M60 41C230 36 330 46 500 40s420 5 620 0 200 4 320 1" fill="none" stroke="#d6eef7" strokeOpacity=".13" strokeWidth="1.2" vectorEffect="non-scaling-stroke" />
    </svg>
    <svg className="cv-sea__bed" viewBox="0 0 1440 60" preserveAspectRatio="none">
      <path d="M0 26C170 10 330 34 520 26S860 6 1040 20s260 14 400 2V60H0Z" fill="#3c5a70" />
      <path d="M0 36C200 24 350 44 560 36S900 20 1080 32s240 10 360 2V60H0Z" fill="#1c2a40" />
    </svg>
  </div>
);

// Each group is one sheet. The colours of the four sheets follow the rock behind them, as on the homepage.
const CVSheet = ({ tone, children }) => (
  <div className={`section-panel cv-sheet cv-sheet--${tone}`}>
    <div className="sheet"><SectionStrata />{children}</div>
  </div>
);

const CVPage = () => (
  <article className="cv">
    <header className="cv-top">
      <CVSea />
      <div className="cv-head">
        <div>
          <h1>Sa’eed Telvari</h1>
          <p className="cv-role">{SITE_CV.title}</p>
          <ul className="cv-contact">
            <li><Icon name="pin" size={15} />{SITE_CV.location}</li>
            <li><a href={`mailto:${SITE_LINKS.email}`}><Icon name="mail" size={15} />{SITE_LINKS.email}</a></li>
            <li><a href={SITE_LINKS.orcid}><Icon name="orcid" size={15} />ORCID {SITE_LINKS.orcidId}</a></li>
            <li><a href={SITE_LINKS.scholar}><Icon name="scholar" size={15} />Google Scholar</a></li>
            <li><a href={SITE_LINKS.linkedin}><Icon name="linkedin" size={15} />linkedin.com/in/{SITE_LINKS.linkedinUser}</a></li>
            <li><a href="https://saeedtelvari.github.io/">saeedtelvari.github.io</a></li>
          </ul>
        </div>
        <img className="cv-mark" src="./assets/logo-s.svg?v=1" alt="" width="72" height="72" />
      </div>
    </header>

    <CVSheet tone="sea">
      <CVSection id="interests" title="Research interests"><p className="cv-interests">{SITE_CV.interests}</p></CVSection>
      <CVSection id="education" title="Education"><CVRows items={SITE_CV.education} /></CVSection>
    </CVSheet>
    <CVSheet tone="slate">
      <CVSection id="experience" title="Research projects and experience"><CVRows items={SITE_CV.experience} /></CVSection>
    </CVSheet>
    <CVSheet tone="shale">
      <CVSection id="publications" title="Publications"><CVPublications /></CVSection>
      <CVSection id="presentations" title="Presentations"><CVRows items={SITE_CV.presentations} /></CVSection>
    </CVSheet>
    <CVSheet tone="deep">
      <CVSection id="teaching" title="Teaching"><CVRows items={SITE_CV.teaching} /></CVSection>
      <CVSection id="service" title="Service"><CVRows items={SITE_CV.service} /></CVSection>
      <CVSection id="volunteer" title="Volunteer experience"><CVRows items={SITE_CV.volunteer} /></CVSection>
      <CVSection id="training" title="Professional training"><CVRows items={SITE_CV.training} /></CVSection>
      <CVSection id="skills" title="Skills">
        <dl className="cv-skills">
          {SITE_CV.skills.map(([area, list]) => <div key={area}><dt>{area}</dt><dd>{list}</dd></div>)}
        </dl>
      </CVSection>
      <CVSection id="recognition" title="Recognition"><CVRows items={SITE_CV.recognition} /></CVSection>
    </CVSheet>
  </article>
);

Object.assign(window, { CVPage });
