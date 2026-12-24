// site-content.js — one source for the facts the homepage and the CV both show.
// Verify any new DOI against Crossref before adding it. Wording rules (2026-10-13):
// "PhD" without dots, the IGE seminar is never "invited", both 2026 awards are runner-up,
// and the SPE upscaling paper carries no speed-up figure.

const SITE_LINKS = {
  email: 'st4014@hw.ac.uk',
  scholar: 'https://scholar.google.co.uk/citations?user=_nGa8EQAAAAJ&hl=en',
  orcid: 'https://orcid.org/0000-0002-4896-295X',
  orcidId: '0000-0002-4896-295X',
  github: 'https://github.com/saeedtelvari',
  githubUser: 'saeedtelvari',
  linkedin: 'https://www.linkedin.com/in/stelvari/',
  linkedinUser: 'stelvari',
};

const SITE_PUBLICATIONS = [
  {
    id: 've-depleted-gas-2026',
    year: 2026,
    title: 'A Vertical Equilibrium Model for CO₂ Migration in Depleted Gas Fields',
    authors: ['Telvari, S.', 'Ramachandran, H.', 'Wang, G.', 'Doster, F.'],
    venue: 'EarthArXiv preprint',
    status: 'Under review in Geoenergy Science and Engineering',
    doi: '10.31223/X5P49D',
    url: 'https://doi.org/10.31223/X5P49D',
    bibtex: `@misc{telvari2026vertical,
  title={A Vertical Equilibrium Model for CO2 Migration in Depleted Gas Fields},
  author={Telvari, Sa'eed and Ramachandran, Harish and Wang, Gang and Doster, Florian},
  howpublished={EarthArXiv preprint},
  note={Under review in Geoenergy Science and Engineering},
  year={2026},
  doi={10.31223/X5P49D}
}`,
  },
  {
    id: 'cnn-upscaling-2026',
    year: 2026,
    title: 'Accelerated Permeability Upscaling: A Convolutional Neural Network Approach',
    authors: ['Sayyafzadeh, M.', 'Telvari, S.', 'Guérillot, D.', 'Sharifi, M.'],
    venue: 'SPE Journal 31(04), 2242–2260',
    status: 'Journal article',
    doi: '10.2118/231836-PA',
    url: 'https://doi.org/10.2118/231836-PA',
    bibtex: `@article{sayyafzadeh2026accelerated,
  title={Accelerated Permeability Upscaling: A Convolutional Neural Network Approach},
  author={Sayyafzadeh, Mohammad and Telvari, Sa'eed and Gu{\\'e}rillot, Dominique and Sharifi, Mohammad},
  journal={SPE Journal},
  volume={31},
  number={04},
  pages={2242--2260},
  year={2026},
  publisher={Society of Petroleum Engineers},
  doi={10.2118/231836-PA}
}`,
  },
  {
    id: 'three-phase-ve-2025',
    year: 2025,
    title: 'Three-Phase VE Simulation of CO₂–Methane–Brine Flow in Reservoirs',
    authors: ['Telvari, S.', 'Ramachandran, H.', 'Wang, G.', 'Doster, F.'],
    venue: 'Sixth EAGE Global Energy Transition Conference & Exhibition (GET 2025), Rotterdam',
    status: 'Extended abstract and poster',
    doi: '10.3997/2214-4609.202521145',
    url: 'https://doi.org/10.3997/2214-4609.202521145',
    bibtex: `@inproceedings{telvari2025three,
  title={Three-Phase VE Simulation of CO2--Methane--Brine Flow in Reservoirs},
  author={Telvari, Sa'eed and Ramachandran, Harish and Wang, Gang and Doster, Florian},
  booktitle={Sixth EAGE Global Energy Transition Conference \\& Exhibition},
  year={2025},
  doi={10.3997/2214-4609.202521145}
}`,
  },
  {
    id: 'digital-sandstone-2023',
    year: 2023,
    title: 'Prediction of two-phase flow properties for digital sandstones using 3D convolutional neural networks',
    authors: ['Telvari, S.', 'Sayyafzadeh, M.', 'Siavashi, J.', 'Sharifi, M.'],
    venue: 'Advances in Water Resources 176, 104442',
    status: 'Journal article',
    doi: '10.1016/j.advwatres.2023.104442',
    url: 'https://doi.org/10.1016/j.advwatres.2023.104442',
    bibtex: `@article{telvari2023prediction,
  title={Prediction of two-phase flow properties for digital sandstones using 3D convolutional neural networks},
  author={Telvari, Sa'eed and Sayyafzadeh, Mohammad and Siavashi, Javad and Sharifi, Mohammad},
  journal={Advances in Water Resources},
  volume={176},
  pages={104442},
  year={2023},
  publisher={Elsevier},
  doi={10.1016/j.advwatres.2023.104442}
}`,
  },
];

const SITE_ACTIVITY = [
  { month: '2026-11', date: 'Nov 2026', title: 'Joint third place, SPE GeoHackathon 2026' },
  { month: '2026-09', date: 'Sep 2026', title: 'Talk and session co-chair, InterPore UK' },
  { month: '2026-09', date: 'Sep 2026', title: 'Approved as MSc demonstrator' },
  { month: '2026-08', date: 'Aug 2026', title: 'Field-scale case study' },
  { month: '2026-06', date: 'Jun 2026', title: 'Team runner-up, EAGE “The Energy–AI Nexus” Hackathon' },
  { month: '2026-05', date: 'May 2026', title: 'Talk at InterPore2026; preprint online' },
  { month: '2026-03', date: 'Mar 2026', title: 'Led an MRST rapid-prototyping session' },
  { month: '2026-02', date: 'Feb 2026', title: 'Seminar talk and SPE bursary' },
  { month: '2025-10', date: 'Oct 2025', title: 'Poster at EAGE GET 2025' },
];

const SITE_PROJECTS = [
  {
    id: 'simulator',
    title: 'VE simulator',
    body: 'CO₂ plumes, trapping and fault leakage, live in the browser. A teaching model of a saline aquifer.',
    links: [
      { label: 'Open the VE simulator', href: './simulator.html' },
      { label: 'Read the method', href: './simulator.html#method' },
    ],
    image: { src: './assets/project-simulator.webp', width: 640, height: 360,
      alt: 'Map view of the VE simulator: a plume under a faulted dome, coloured by trapping class.' },
  },
  {
    id: 'geohackathon',
    title: 'AI agent for geothermal design',
    meta: 'Joint third, GeoHackathon 2026',
    body: 'An LLM agent designs a deep-geothermal plant that heats and cools a district. A physics gate checks every run.',
    links: [
      { label: 'See the showcase', href: './geohackathon.html' },
      { label: 'Pull request', href: 'https://github.com/GEMINI-Digital-Twin/gemini-geothermal-suite-open/pull/68' },
    ],
    image: { src: './assets/project-geohackathon.webp', width: 640, height: 360,
      alt: 'The submitted geothermal plant in section: two doublets from a district down to a reservoir at 3.2 km.' },
  },
  {
    id: 'fault-detection',
    title: '3D fault detection for MRST',
    body: 'Finds fault faces on Cartesian and unstructured grids.',
  },
];

const SITE_CV = {
  title: 'PhD Candidate in Petroleum Engineering',
  location: 'Edinburgh, UK',
  interests: 'Reservoir simulation, CO₂ storage, vertical-equilibrium models, multiphase and compositional flow, machine learning for upscaling and digital rock, fractured reservoirs.',
  education: [
    { date: '2024 – present', title: 'PhD in Petroleum Engineering', place: 'Heriot-Watt University, Edinburgh',
      details: ['Thesis: Developing Vertical Equilibrium Models for Simulating CO₂ Storage in Depleted Gas Reservoirs'] },
    { date: '2022 – 2024', title: 'MSc in Petroleum Engineering (Reservoir)', place: 'Amirkabir University of Technology, Tehran',
      details: ['GPA 3.65/4 (17.23/20)', 'Thesis: Machine Learning Methods in Upscaling Fine-scale Discrete Fracture Models'] },
    { date: '2018 – 2022', title: 'BSc in Petroleum Engineering', place: 'Amirkabir University of Technology, Tehran',
      details: ['GPA 17.43/20', 'Thesis: Prediction of two-phase flow properties for digital sandstones using 3D CNNs'] },
  ],
  experience: [
    { date: '2024 – present', title: 'Doctoral research: vertical-equilibrium modelling', place: 'Institute of GeoEnergy Engineering, Heriot-Watt University',
      details: ['Reduced-order models of CO₂–methane–brine migration in depleted gas reservoirs, for screening, uncertainty analysis and field-scale forecasting.'] },
    { date: '2026', title: 'Field-scale VE case study', place: 'European CO₂ storage project',
      details: ['VE models for a field-scale case study of depleted gas fields.'] },
    { date: '', title: '3D fault-detection tool for MRST', place: 'MuPhi research group, Heriot-Watt University',
      details: ['Extended a 2D code to 3D; it finds fault faces with signed distance fields on Cartesian and unstructured grids and is used by members of the MuPhi group.'] },
    { date: '2022 – 2026', title: 'Machine-learning permeability upscaling', place: 'Amirkabir University of Technology',
      details: ['CNN workflows that estimate effective permeability from heterogeneous fine-scale reservoir models.'] },
    { date: '2021 – 2023', title: 'Two-phase flow prediction for digital sandstones', place: 'Amirkabir University of Technology',
      details: ['3D convolutional neural networks that predict relative permeability and capillary pressure from digital-rock images.'] },
  ],
  presentations: [
    { date: 'Sep 2026', title: 'A Compositional Vertical Equilibrium Model for CO₂ Storage in Depleted Gas Reservoirs', place: 'Oral, 9th InterPore UK Chapter Conference, Edinburgh' },
    { date: 'May 2026', title: 'Vertical-Equilibrium Modelling of CO₂ Migration in Depleted Reservoirs', place: 'Oral, InterPore2026, 18th Annual Meeting, Nantes' },
    { date: 'Feb 2026', title: 'A Vertical Equilibrium Model for CO₂ Migration in Depleted Gas Fields', place: 'Seminar talk, IGE GeoEnergy Seminar Series, Heriot-Watt University' },
    { date: 'Oct 2025', title: 'Three-Phase VE Simulation of CO₂–Methane–Brine Flow in Reservoirs', place: 'Poster, Sixth EAGE Global Energy Transition Conference (GET 2025), Rotterdam' },
  ],
  teaching: [
    { date: '2026 – 2027', title: 'Approved Demonstrator, MSc Petroleum Engineering', place: 'Heriot-Watt University, Edinburgh',
      details: ['Formation Evaluation labs (Nov 2026); Production Technology PipeSim tutorials (Jan – Feb 2027)'] },
    { date: 'Feb – Apr 2026', title: 'Co-organiser and lead instructor, MATLAB/MRST workshop series', place: 'SET-IT, Heriot-Watt University',
      details: ['Led “Simulator Development with MRST’s Rapid Prototyping Framework” for IGE PhD students and postdocs'] },
    { date: 'MSc', title: 'Teaching assistant', place: 'Amirkabir University of Technology, Tehran',
      details: ['Advanced Naturally Fractured Reservoirs; Advanced Enhanced Oil Recovery (Eclipse and Petrel tutorials)'] },
  ],
  service: [
    { date: 'Sep 2026', title: 'Session co-chair, 9th InterPore UK Chapter Conference', place: 'Session 1: Multiphase Phenomena, with Dr Sarah Perez, Edinburgh' },
    { date: '2026', title: 'Co-reviewer, Geophysical Research Letters', place: 'Manuscript review with Prof. Florian Doster' },
    { date: 'May 2026', title: 'Conference volunteer, InterPore2026', place: 'Technical session support for minisymposia MS05 and MS08, Nantes' },
    { date: '2025', title: 'Webmaster, SPE Heriot-Watt University Student Chapter', place: 'SPE officer certificate of appreciation; the chapter won the 2026 SPE Regional Outstanding Student Chapter Award' },
    { date: '', title: 'Web contributor', place: 'SET-IT research community and MuPhi Research Group websites' },
  ],
  training: [
    { date: 'Sep 2026', title: 'SLB Intersect CCS training', place: 'Five-day course' },
    { date: 'Mar 2026', title: 'CMG Carbon Capture Underground Storage Modelling', place: 'Certificate of achievement, CMG CO₂ storage workshop' },
  ],
  skills: [
    ['Programming', 'Python, MATLAB, Julia, Rust, LaTeX'],
    ['Machine learning', 'TensorFlow, PyTorch, scikit-learn, OpenCV, OpenPNM'],
    ['Reservoir simulation', 'MRST, Eclipse, Intersect, CMG, Petrel RE, PipeSim, Saphir, PVTSim'],
    ['CFD and imaging', 'OpenFOAM, PerGeos, SALOME, MeshLab'],
    ['Tools', 'Linux, Docker, Git, Jupyter, VS Code'],
  ],
  recognition: [
    { date: '2024 – present', title: 'James Watt Scholarship', place: 'Full PhD funding, Heriot-Watt University' },
    { date: '2026', title: 'Runner-up, SPE Aberdeen Section Student Bursary', place: '£1,000 awarded' },
    { date: '2026', title: 'Joint third place, SPE GeoHackathon 2026 (solo team)', place: 'LLM agent for geothermal heating and cooling design on GEMINI' },
    { date: '2026', title: 'Team runner-up, EAGE “The Energy–AI Nexus” Hackathon', place: 'EAGE Annual 2026, Aberdeen' },
    { date: '', title: 'National undergraduate scholarship', place: 'Full tuition waiver' },
  ],
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { SITE_LINKS, SITE_PUBLICATIONS, SITE_ACTIVITY, SITE_PROJECTS, SITE_CV };
}
