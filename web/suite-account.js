// Shared by the local desktop web views. Only display preferences cross this bridge.
window.bindSuiteProfile = function ({desktop, token, restore}) {
  const byId = id => document.getElementById(id);
  const panel = byId('accountPanel'), btn = byId('profileButton'), action = byId('accountAction');
  const hint = byId('accountHint'), title = byId('accountTitle');
  let revision = '', member = false, applying = false, chain = Promise.resolve();
  function show(open) {
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
  }
  function sync(page='profile', changes=null) {
    if (!desktop || !token) return;
    const source = revision;
    chain = chain.then(async () => {
      if (changes && (!member || source !== revision)) return;
      const params = new URLSearchParams({t:token});
      if (changes) {
        params.set('revision', source);
        for (const [k,v] of Object.entries(changes)) params.set(k,v);
      }
      if (page==='account' && document.documentElement.dataset.theme==='light') params.set('light','1');
      const resp = await fetch('/api/'+page+'?'+params, {
        method: page==='account' || changes ? 'POST' : 'GET', cache:'no-store',referrerPolicy:'no-referrer'
      });
      if(!resp.ok) throw new Error();
      const [type, theme, generation, unit, mode, cover] = (await resp.text()).split('|');
      if(!/^(guest|member)$/.test(type) || !/^[a-f0-9]{32}$/.test(generation)) throw new Error();
      const changed = !!revision && generation !== revision;
      member = type==='member';
      revision = generation;
      if(member || changed) {
        applying=true;
        try { restore({theme,unit,mode,cover:cover==='1',changed}); }
        finally { applying=false; }
      }
      btn.classList.toggle('member',member);
      title.textContent=member?'Ο λογαριασμός μου':'Επισκέπτης';
      hint.textContent=member?'Οι προτιμήσεις σου αποθηκεύονται σε αυτή τη συσκευή.':'Όλα τα εργαλεία λειτουργούν χωρίς σύνδεση. Συνδέσου για να κρατήσεις τις προτιμήσεις σου.';
      action.textContent=member?'Διαχείριση λογαριασμού':'Σύνδεση ή εγγραφή';
      if(page==='account')show(false);
    }).catch(() => {
      hint.textContent='Δεν ήταν δυνατή η πρόσβαση στο προφίλ. Κλείσε τυχόν ανοιχτό NillyShell AI και δοκίμασε ξανά.';
    }).finally(()=>{if(page==='account')action.disabled=false;});
  }
  btn.addEventListener('click',()=>{show(panel.hidden);if(!panel.hidden)sync()});
  document.addEventListener('click',e=>{if(!e.target.closest('.profile-wrap'))show(false)});
  document.addEventListener('keydown',e=>{if(e.key==='Escape' && !panel.hidden){show(false);btn.focus()}});
  action.addEventListener('click',()=>{action.disabled=true;sync('account')});
  if(!desktop || !token) {
    action.hidden=true;
    hint.textContent='Η σύνδεση είναι διαθέσιμη στην εφαρμογή για Windows.';
  } else {
    window.addEventListener('focus',()=>sync());
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)sync()});
    sync();
  }
  return changes=>{if(!applying && member)sync('profile',changes)};
};
