const main = document.querySelector('main');
const cv = 'Développeuse backend à Nantes. Trois ans de développement en Python. Maintenance d’une API Django. Optimisation de requêtes PostgreSQL.';
const offers = [
  { title:'Développeuse backend Python', company:'Atelier Sillage', city:'Nantes', work:'Hybride', contract:'CDI', day:26, salaryMax:52000, score:92, mission:'Faire évoluer l’API de gestion des expéditions.', reason:'La maintenance d’une API Django correspond au cœur des missions. Les trois ans de pratique Python couvrent l’expérience demandée.', quote:'Maintenance d’une API Django.', gap:'L’annonce demande de rédiger des tests avec pytest. Le CV ne précise pas l’outil utilisé.' },
  { title:'Ingénieure logiciel Python', company:'Maison Rivage', city:'Rennes', work:'Intégral', contract:'CDI', day:28, salaryMax:48000, score:84, mission:'Développer les services de traitement de données de vente.', reason:'La pratique de Python et de PostgreSQL répond aux besoins du poste, ouvert dès deux ans d’expérience.', quote:'Optimisation de requêtes PostgreSQL.', gap:'Le déploiement sur AWS est demandé. Le CV ne documente pas cette pratique.' },
  { title:'Développeuse full stack', company:'Bureau Orme', city:'Nantes', work:'Sur site', contract:'CDD', day:27, salaryMax:null, score:68, mission:'Construire les écrans de suivi et maintenir les services Python.', reason:'La partie backend correspond à l’expérience documentée. La moitié des missions porte sur les écrans React.', quote:'Trois ans de développement en Python.', gap:'React est exigé pour les missions frontend et ne figure pas dans le CV.' }
];
let filename = '', target = 'Développeuse backend', timer;
const tone = n => n >= 75 ? '' : n >= 50 ? 'mid' : 'low';
const back = '<a class="link" href="#accueil">← Accueil</a>';
const detailCv = '<details><summary>Consulter le CV fictif</summary><blockquote>'+cv+'</blockquote></details>';
const criteria = { period:'', mode:'', salary:'' };
let analysedOffers = offers;
const searchFields = `<fieldset class="criteria"><legend>Filtres avant analyse</legend>
  <label class="field">Date de publication<select name="period"><option value="">Toutes les dates</option><option value="24">Dernières 24 h</option><option value="48">Dernières 48 h</option><option value="72">Dernières 72 h</option></select></label>
  <label class="field">Mode de travail<select name="mode"><option value="">Tous les modes</option><option>Hybride</option><option value="Intégral">Télétravail intégral</option><option>Sur site</option></select></label>
  <label class="field">Salaire fixe minimum (brut annuel)<span class="money"><input name="salary" type="number" step="1" min="0" placeholder="Sans minimum" aria-describedby="salary-help"><span>€</span></span></label>
  <small id="salary-help">Un minimum exclut les offres sans salaire fixe annoncé.</small>
</fieldset>`;
function bindCriteria(){
  for (const control of main.querySelectorAll('.criteria select, .criteria input')){
    control.value = criteria[control.name];
    control.oninput = () => {criteria[control.name] = control.value;};
  }
}
// La simulation se déroule le 28 novembre à midi, avec des annonces publiées à midi.
function matchesCriteria(job){
  return (!criteria.period || (28-job.day)*24 <= Number(criteria.period)) &&
    (!criteria.mode || job.work === criteria.mode) &&
    (!criteria.salary || (job.salaryMax !== null && job.salaryMax >= Number(criteria.salary)));
}
function home(){
  main.innerHTML = `<section class="banner"><div><h1>Trouvez votre<br>prochain poste.</h1><p>Un CV, des offres France Travail et un classement qui explique chaque correspondance.</p></div>
  <svg class="routes" viewBox="0 0 450 210" role="img" aria-label="Un CV mène à trois offres classées par correspondance">
  <g fill="none" stroke-width="9"><path stroke="#bfa9f3" d="M22 106h75q19 0 38-20l44-44q12-12 30-12h178"/><path stroke="#ffc2ab" d="M22 106h365"/><path stroke="#e8f390" d="M22 106h97q18 0 34 16l43 44q13 13 32 13h159"/></g>
  <g stroke="#31253e" stroke-width="5"><circle cx="34" cy="106" r="15" fill="white"/><circle cx="384" cy="30" r="10" fill="#bfa9f3"/><circle cx="384" cy="106" r="10" fill="#ffc2ab"/><circle cx="384" cy="179" r="10" fill="#e8f390"/></g>
  <g fill="#fff" font-family="Arial,sans-serif" font-weight="700" font-size="16"><text x="21" y="146">CV</text><text x="405" y="36">92</text><text x="405" y="112">84</text><text x="405" y="185">68</text></g></svg></section>
  <section class="start"><div class="upload"><div class="row"><h2>Déposer mon CV</h2><span class="quota">2 essais disponibles</span></div><div class="zone"><div class="upload-icon" aria-hidden="true">↑</div><div><b>Glissez votre CV ici</b><p class="meta">PDF ou DOCX · 5 Mo maximum</p></div><button class="primary" id="choose">Choisir un fichier</button></div><input hidden type="file" id="file" accept=".pdf,.docx"><p class="err" role="alert" id="error"></p><a class="link" href="#exemple">Voir un exemple de classement →</a><p class="privacy-note">Le contexte du CV est transmis au fournisseur de notation. QJFit traite le fichier en mémoire, puis écarte le fichier, le texte et le profil extrait.</p></div><aside class="criteria-panel">${searchFields}</aside></section>`;
  if(timer){
    document.querySelector('.criteria-panel').hidden = true;
    document.querySelector('.upload').innerHTML = '<h2>Analyse en cours</h2><p class="lede">Vous pouvez retrouver la progression de votre dépôt.</p><a class="primary" href="#analyse">Suivre mon analyse →</a>';
    return;
  }
  bindCriteria();
  const file = document.querySelector('#file');
  document.querySelector('#choose').onclick = () => file.click();
  file.onchange = () => selectFile(file.files);
  const zone = document.querySelector('.zone');
  zone.ondragover = e => { e.preventDefault(); zone.classList.add('drop'); };
  zone.ondragleave = () => zone.classList.remove('drop');
  zone.ondrop = e => { e.preventDefault(); zone.classList.remove('drop'); selectFile(e.dataTransfer.files); };
}
function selectFile(files){
  if (!files.length) return;
  if (files.length !== 1 || !/\.(pdf|docx)$/i.test(files[0].name) || files[0].size > 5*1024*1024){
    document.querySelector('#error').textContent = 'Choisissez un seul fichier PDF ou DOCX de 5 Mo maximum.';
    document.querySelector('#file').value = '';
    return;
  }
  filename = files[0].name;
  location.hash = 'preparer';
}
function prepare(){
  main.innerHTML = `<section class="inside">${back}<h1>Préparer l’analyse</h1><p class="hint">Simulation avec un CV fictif. Votre fichier reste sur cet appareil.</p><div class="row selected"><b id="name"></b><a href="#accueil" class="link">Retirer le CV</a></div><form><label class="field">Poste recherché<input required id="target"></label><details><summary>Voir le texte qui sera envoyé</summary><blockquote>${cv}</blockquote></details>${searchFields}<button class="primary">Lancer l’analyse →</button></form></section>`;
  bindCriteria();
  document.querySelector('#name').textContent = filename;
  document.querySelector('#target').value = target;
  main.querySelector('form').onsubmit = e => {e.preventDefault(); target = document.querySelector('#target').value; analysedOffers=offers.filter(matchesCriteria); location.hash='analyse';};
}
const viewStates = new Map();
function results(){
  const example = location.hash === '#exemple';
  const pool = example ? offers : analysedOffers;
  main.innerHTML = `<section class="inside">${back}<h1>${location.hash === '#exemple' ? 'Exemple de classement' : 'Mon classement'}</h1><p class="lede">${example ? 'Trois offres pour le CV fictif d’une développeuse backend à Nantes.' : 'Résultats simulés à partir du CV fictif et de vos critères.'}</p>${detailCv}<details class="controls"><summary>Filtrer les offres</summary><div class="filters"><label class="field">Note minimum<select id="score"><option value="0">Toutes les notes</option><option value="75">75 / 100</option><option value="90">90 / 100</option></select></label><label class="field">Contrat<select id="contract"><option>Tous</option><option>CDI</option><option>CDD</option></select></label><label class="field">Mode de travail<select id="work"><option>Tous</option><option>Hybride</option><option>Intégral</option><option>Sur site</option></select></label></div></details><div class="row"><span class="label" id="count" aria-live="polite"></span><label class="hint">Trier par <select id="sort"><option>Note</option><option>Date de publication</option></select></label></div><div id="list"></div><div class="row end"><a class="secondary" href="#accueil">← Retour à l’accueil</a><button class="link" id="csv">Exporter en CSV ↓</button></div></section>`;
  const get = id => document.getElementById(id);
  function visible(){
    return pool.filter(j=>j.score >= Number(get('score').value) && ['Tous',j.contract].includes(get('contract').value) && ['Tous',j.work].includes(get('work').value)).sort((a,b)=>get('sort').selectedIndex ? b.day-a.day : b.score-a.score);
  }
  function draw(){
    const rows = visible();
    get('count').textContent = rows.length+' offre'+(rows.length>1?'s':'');
    get('csv').hidden = !rows.length;
    get('list').innerHTML = rows.map(j=>`<details class="offer"><summary><span class="score ${tone(j.score)}">${j.score}<small>/100</small></span><span><strong>${j.title}</strong><span class="meta">${j.company} · ${j.city} · ${j.contract} · ${j.work}</span></span></summary><div class="explain"><span class="meta">France Travail · ${j.day} novembre 2026</span><p>${j.mission}</p><b>Pourquoi cette note&nbsp;?</b><p>${j.reason}</p><blockquote>«&nbsp;${j.quote}&nbsp;» <small>— CV fictif</small></blockquote><b>Compétences demandées à confirmer</b><p>${j.gap}</p></div></details>`).join('') || (!pool.length ? '<p class="selected">Aucune offre fictive ne correspond à ces critères. <a href="#accueil" class="link">Ajuster ma recherche</a></p>' : '<p class="selected">Aucune offre avec ces filtres. <button id="reset" class="link">Réinitialiser les filtres</button></p>');
    if(get('reset')) get('reset').onclick = () => { main.querySelectorAll('.filters select').forEach(el=>el.selectedIndex=0);remember();draw(); };
  }
  const selects = [...main.querySelectorAll('select')];
  const route = location.hash;
  const previous = viewStates.get(route);
  if(previous) selects.forEach((select,index)=>select.value=previous[index]);
  function remember(){viewStates.set(route,selects.map(select=>select.value));}
  selects.forEach(select=>select.onchange=()=>{remember();draw();});
  get('csv').onclick=()=>{
    const rows=[['Poste','Entreprise','Lieu','Contrat','Mode','Note','Source'],...visible().map(j=>[j.title,j.company,j.city,j.contract,j.work,j.score,'France Travail'])];
    const url=URL.createObjectURL(new Blob(['\uFEFF'+rows.map(r=>r.join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='qjfit-exemple.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  };
  draw();
}
function render(){
  const route = location.hash.slice(1) || 'accueil';
  document.querySelectorAll('nav a').forEach(a => {
    const active = a.hash === '#' + route || (a.id === 'resume' && ['preparer','analyse'].includes(route));
    if(active) a.setAttribute('aria-current','page');
    else a.removeAttribute('aria-current');
  });
  document.title = 'QJFit · ' + ({accueil:'Accueil',exemple:'Exemple de classement',preparer:'Préparer mon analyse',analyse:'Analyse en cours',classement:'Mon classement'}[route] || 'Accueil');
  switch(location.hash){
    case '#classement': if (!completed) {location.replace('#accueil');return;} results();break;
    case '#exemple':results();break;
    case '#preparer': if(filename){prepare();break;} location.replace('#accueil');return;
    case '#analyse':
      if (!filename && !timer) {location.replace(completed ? '#classement' : '#accueil');return;}
      main.innerHTML='<section class="inside status"><h1>Comparaison en cours…</h1><p class="lede">Les missions et les compétences sont comparées au CV fictif.</p><a class="secondary" href="#accueil">← Retour à l’accueil</a></section>';
      if (!timer) {
        setResume('analyse');
        timer=setTimeout(()=>{
          timer=undefined; completed=true; viewStates.delete('#classement'); filename=''; setResume('classement');
          if(location.hash==='#analyse') location.replace('#classement');
          else if(!location.hash || location.hash==='#accueil') home();
        },1800);
      } break;
    default: filename='';target='Développeuse backend';home();
  }
  if (filename && route === 'preparer') setResume('preparer');
  if (route === 'accueil' && !timer) setResume(completed ? 'classement' : '');
  window.scrollTo(0,0);
  main.focus({preventScroll:true});
}
let completed=false;
function setResume(route){
  const link=document.querySelector('#resume');
  link.hidden=!route;
  link.href='#'+route;
}
const media=matchMedia('(prefers-color-scheme: dark)');
const theme=document.querySelector('#theme');
let preference;
try {preference=localStorage.getItem('qjfit-theme');} catch {}
function applyTheme(){
  const dark=preference ? preference==='dark' : media.matches;
  document.documentElement.dataset.theme=dark?'dark':'light';
  theme.setAttribute('aria-pressed',String(dark));
  theme.firstElementChild.textContent=dark?'☀':'☾';
}
theme.onclick=()=>{
  preference=document.documentElement.dataset.theme==='dark'?'light':'dark';
  try {localStorage.setItem('qjfit-theme',preference);} catch {}
  applyTheme();
};
media.addEventListener('change',applyTheme);
applyTheme();
document.querySelector('.skip').onclick=e=>{e.preventDefault();main.focus();};
window.addEventListener('hashchange',render);
render();
