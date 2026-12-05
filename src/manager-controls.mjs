/**
 * TEAMHUB manager controls — staged frontend module.
 * Mount only after the tenant foundation migrations are approved and applied.
 * The server RPCs remain the authority; client-side checks are UX only.
 */
const COMPONENT_KEY = /^[a-z][a-z0-9_.-]{1,79}$/;
const SAFE_LAYOUTS = new Set(['default','compact','comfortable','wide','card','list','table','minimal']);
const SAFE_PLACEMENTS = new Set(['sidebar','topbar','dashboard','manager_home','employee_home','section']);
const SAFE_STYLE_KEYS = new Set(['density','surface','border','radius','columns','accent','text_size']);
const SAFE_STYLE_VALUES = {
  density: new Set(['compact','comfortable']),
  surface: new Set(['plain','card','raised']),
  border: new Set(['none','subtle','strong']),
  radius: new Set(['none','small','medium','large']),
  columns: new Set(['1','2','3','4']),
  accent: new Set(['default','turquoise','blue','green','amber']),
  text_size: new Set(['small','normal','large'])
};


const PLACEMENT_SELECTOR = {
  sidebar: '[data-th-placement="sidebar"]',
  topbar: '[data-th-placement="topbar"]',
  dashboard: '[data-th-placement="dashboard"]',
  manager_home: '[data-th-placement="manager_home"]',
  employee_home: '[data-th-placement="employee_home"]',
  section: '[data-th-placement="section"]'
};
const TOKEN_STYLES = {
  density: { compact: { padding:'8px', gap:'8px' }, comfortable: { padding:'14px', gap:'14px' } },
  surface: { plain: { background:'transparent', boxShadow:'none' }, card: { background:'var(--surface-soft,#f5f9fb)', boxShadow:'none' }, raised: { background:'var(--surface,#fff)', boxShadow:'0 5px 18px #102b3f14' } },
  border: { none: { border:'0' }, subtle: { border:'1px solid var(--line,#dce8ee)' }, strong: { border:'2px solid var(--line-strong,#9bb2c0)' } },
  radius: { none: { borderRadius:'0' }, small: { borderRadius:'6px' }, medium: { borderRadius:'12px' }, large: { borderRadius:'18px' } },
  columns: { '1': { gridTemplateColumns:'1fr' }, '2': { gridTemplateColumns:'repeat(2,minmax(0,1fr))' }, '3': { gridTemplateColumns:'repeat(3,minmax(0,1fr))' }, '4': { gridTemplateColumns:'repeat(4,minmax(0,1fr))' } },
  text_size: { small: { fontSize:'12px' }, normal: { fontSize:'14px' }, large: { fontSize:'17px' } },
  accent: { default: { '--th-accent':'var(--brand,#176477)' }, turquoise: { '--th-accent':'#85ced1' }, blue: { '--th-accent':'#3b82f6' }, green: { '--th-accent':'#16a34a' }, amber: { '--th-accent':'#d97706' } }
};

/**
 * Registry of real TEAMHUB surfaces. Each selector points to an existing app element;
 * no HTML is generated from tenant data and no application logic is replaced.
 */
export const TEAMHUB_COMPONENT_CATALOG = [
  { key:'manager.sidebar', label:'القائمة الجانبية للمدير', label_en:'Manager sidebar', selector:'#mgrSidebar', group:'manager', placement:'sidebar', lockedVisibility:true },
  { key:'manager.topbar', label:'الشريط العلوي للمدير', label_en:'Manager top bar', selector:'#mgrTopbar', group:'manager', placement:'topbar' },
  { key:'manager.home', label:'لوحة المدير الرئيسية', label_en:'Manager dashboard', selector:'#dashboardSection', group:'manager', placement:'dashboard' },
  { key:'manager.home-widgets', label:'بطاقات ملخص المدير', label_en:'Manager summary cards', selector:'#homeWidgets', group:'manager', placement:'manager_home' },
  { key:'manager.employees', label:'إدارة الموظفين', label_en:'Employee management', selector:'#employeesSection', group:'manager', placement:'section' },
  { key:'manager.sales', label:'إدارة المبيعات', label_en:'Sales management', selector:'#salesManagementSection', group:'manager', placement:'section' },
  { key:'manager.reports', label:'التقارير', label_en:'Reports', selector:'#reportsSection', group:'manager', placement:'section' },
  { key:'manager.customers', label:'العملاء', label_en:'Customers', selector:'#customersSection', group:'manager', placement:'section' },
  { key:'manager.settings', label:'إعدادات النظام', label_en:'System settings', selector:'#settingsSection', group:'manager', placement:'section' },
  { key:'employee.home', label:'الصفحة الرئيسية للموظف', label_en:'Employee home', selector:'#employeeDashboardSection', group:'employee', placement:'employee_home', lockedVisibility:true },
  { key:'employee.today', label:'ملخص اليوم', label_en:'Today panel', selector:'.emp-tab[data-tab="today"]', group:'employee', placement:'employee_home' },
  { key:'employee.report', label:'التقرير اليومي', label_en:'Daily report', selector:'.emp-tab[data-tab="report"]', group:'employee', placement:'employee_home' },
  { key:'employee.sales', label:'مبيعات الموظف', label_en:'Employee sales', selector:'.emp-tab[data-tab="sales"]', group:'employee', placement:'employee_home' },
  { key:'employee.customers', label:'عملاء الموظف', label_en:'Employee customers', selector:'.emp-tab[data-tab="customers"]', group:'employee', placement:'employee_home' },
  { key:'employee.chat', label:'رسائل الموظف', label_en:'Employee messages', selector:'.emp-tab[data-tab="chat"]', group:'employee', placement:'employee_home' },
  { key:'employee.account', label:'حساب الموظف', label_en:'Employee account', selector:'.emp-tab[data-tab="account"]', group:'employee', placement:'employee_home' },
  { key:'employee.nav', label:'شريط تنقل الموظف', label_en:'Employee navigation', selector:'#empNav', group:'employee', placement:'employee_home', lockedVisibility:true },
  ...['home','employees','daysoff','sales','reports','dailycontrols','monthly','customers','campaigns','smart','contracts','alerts','settings']
    .map(key => ({ key:'manager.nav.'+key, label:'قائمة المدير: '+key, label_en:'Manager menu: '+key, selector:'#mgrSidebar [data-nav="'+key+'"]', group:'manager', placement:'sidebar', nav:true, lockedVisibility:key === 'home' || key === 'settings' })),
  ...['today','report','sales','customers','chat','account']
    .map(key => ({ key:'employee.nav.'+key, label:'تنقل الموظف: '+key, label_en:'Employee tab: '+key, selector:'#empNav [data-etab="'+key+'"]', group:'employee', placement:'employee_home', nav:true }))
];

const COMPONENT_BASELINES = new WeakMap();
const COMPONENT_STYLE_PROPERTIES = [
  'padding','gap','width','maxWidth','borderRadius','boxShadow','gridAutoFlow',
  'gridTemplateColumns','overflowX','border','background','fontSize','order'
];
function rememberComponentBaseline(node) {
  if (!node || COMPONENT_BASELINES.has(node)) return;
  const styles = {};
  for (const property of COMPONENT_STYLE_PROPERTIES) styles[property] = node.style?.[property] || '';
  COMPONENT_BASELINES.set(node, {
    hidden: Boolean(node.hidden),
    ariaHidden: node.getAttribute?.('aria-hidden') ?? null,
    accent: node.style?.getPropertyValue?.('--th-accent') || node.style?.['--th-accent'] || '',
    styles,
    layout: node.dataset?.thLayout,
    placement: node.dataset?.thPlacement,
    displayOrder: node.dataset?.thDisplayOrder
  });
}
function restoreComponentBaseline(node) {
  const baseline = COMPONENT_BASELINES.get(node);
  if (!baseline) return;
  node.hidden = baseline.hidden;
  for (const property of COMPONENT_STYLE_PROPERTIES) {
    if (node.style) node.style[property] = baseline.styles[property];
  }
  if (baseline.ariaHidden === null) node.removeAttribute?.('aria-hidden');
  else node.setAttribute?.('aria-hidden', baseline.ariaHidden);
  if (node.style?.setProperty) {
    if (baseline.accent) node.style.setProperty('--th-accent', baseline.accent);
    else node.style.removeProperty('--th-accent');
  } else if (node.style) node.style['--th-accent'] = baseline.accent;
  if (node.dataset) {
    if (baseline.layout === undefined) delete node.dataset.thLayout;
    else node.dataset.thLayout = baseline.layout;
    if (baseline.placement === undefined) delete node.dataset.thPlacement;
    else node.dataset.thPlacement = baseline.placement;
    if (baseline.displayOrder === undefined) delete node.dataset.thDisplayOrder;
    else node.dataset.thDisplayOrder = baseline.displayOrder;
  }
}

export function registerTeamHubComponents(root = document) {
  const found = [];
  for (const item of TEAMHUB_COMPONENT_CATALOG) {
    let nodes = [];
    try { nodes = [...root.querySelectorAll(item.selector)]; } catch (_) {}
    for (const node of nodes) {
      rememberComponentBaseline(node);
      node.dataset.thComponentKey = item.key;
      node.dataset.thDefaultPlacement = item.placement;
      node.dataset.thComponentGroup = item.group;
    }
    if (nodes.length) found.push({ key:item.key, label:item.label, label_en:item.label_en, placement:item.placement, group:item.group, nav:Boolean(item.nav), lockedVisibility:Boolean(item.lockedVisibility) });
  }
  return found;
}

/** Resolve effective component settings with explicit specificity: member > team > role > company default. */
export function resolveComponentSettings(componentKey, rows, context = {}) {
  const matches = (row, scope) => row.component_key === componentKey && (
    scope === 'member' ? (row.membership_id ?? row.target_membership_id) === context.membershipId :
    scope === 'team' ? (row.team_id ?? row.target_team_id) && (context.teamIds || []).includes(row.team_id ?? row.target_team_id) :
    scope === 'role' ? (row.role_id ?? row.target_role_id) === context.roleId :
    !(row.membership_id ?? row.target_membership_id) && !(row.team_id ?? row.target_team_id) && !(row.role_id ?? row.target_role_id)
  );
  const priority = ['default','role','team','member'];
  let winner = null;
  for (const scope of priority) {
    const candidate = rows.find(row => matches(row, scope));
    if (candidate) winner = candidate;
  }
  return winner;
}

/** Apply server-loaded settings to already registered UI components; never creates executable markup. */
export function applyCompanyComponentSettings({ root, registry, rows, context = {} }) {
  if (!root || !Array.isArray(registry) || !Array.isArray(rows)) throw new Error('Invalid component renderer inputs');
  const applied = [];
  for (const item of registry) {
    if (!COMPONENT_KEY.test(String(item.key || ''))) continue;
    const node = root.querySelector(`[data-th-component-key="${item.key}"]`);
    if (!node) continue;
    rememberComponentBaseline(node);
    restoreComponentBaseline(node);
    const setting = resolveComponentSettings(item.key, rows, context);
    if (!setting) { applied.push({ key:item.key, visible:true, source:'registry-default' }); continue; }
    const visible = item.lockedVisibility ? true : setting.is_enabled !== false;
    node.hidden = !visible;
    node.setAttribute('aria-hidden', visible ? 'false' : 'true');
    const layout = SAFE_LAYOUTS.has(setting.layout_variant) ? setting.layout_variant : 'default';
    node.dataset.thLayout = layout;
    // Apply only predictable presentation rules; never accept arbitrary CSS from the database.
    if (layout === 'compact') { node.style.padding = '8px'; node.style.gap = '8px'; }
    else if (layout === 'comfortable') { node.style.padding = '16px'; node.style.gap = '16px'; }
    else if (layout === 'wide') { node.style.width = '100%'; node.style.maxWidth = 'none'; }
    else if (layout === 'card') { node.style.borderRadius = '14px'; node.style.boxShadow = '0 5px 18px #102b3f14'; }
    else if (layout === 'list') { node.style.gridAutoFlow = 'row'; node.style.gridTemplateColumns = '1fr'; }
    else if (layout === 'table') { node.style.overflowX = 'auto'; node.style.maxWidth = '100%'; }
    else if (layout === 'minimal') { node.style.boxShadow = 'none'; node.style.border = '0'; }
    // Keep legacy application roots in place so existing event handlers and tab logic remain attached.
    node.dataset.thPlacement = SAFE_PLACEMENTS.has(setting.placement) ? setting.placement : (item.placement || 'section');
    const order = Number(setting.display_order);
    if (Number.isInteger(order)) { node.style.order = String(order); node.dataset.thDisplayOrder = String(order); }
    const tokens = setting.style_tokens && typeof setting.style_tokens === 'object' ? setting.style_tokens : {};
    for (const [key, value] of Object.entries(tokens)) {
      const styles = TOKEN_STYLES[key]?.[String(value)];
      if (styles) Object.assign(node.style, styles);
    }
    applied.push({ key:item.key, visible, source:(setting.membership_id ?? setting.target_membership_id)?'member':(setting.team_id ?? setting.target_team_id)?'team':(setting.role_id ?? setting.target_role_id)?'role':'company' });
  }
  return applied;
}

export function validateOfficePolicy(input) {
  const latitude = Number(input.latitude);
  const longitude = Number(input.longitude);
  const radius = Number(input.radius);
  const accuracy = Number(input.accuracy);
  if (!Number.isFinite(latitude) || latitude < -90 || latitude > 90) throw new Error('Invalid latitude');
  if (!Number.isFinite(longitude) || longitude < -180 || longitude > 180) throw new Error('Invalid longitude');
  if (!Number.isInteger(radius) || radius < 10 || radius > 5000) throw new Error('Radius must be 10–5000 metres');
  if (!Number.isInteger(accuracy) || accuracy < 1 || accuracy > 1000) throw new Error('GPS accuracy must be 1–1000 metres');
  const timezone = String(input.timezone || '').trim();
  if (timezone.length > 80 || (timezone && !/^[A-Za-z_+-]+(?:\/[A-Za-z0-9_+.-]+)*$/.test(timezone))) throw new Error('Invalid IANA timezone');
  return { latitude, longitude, radius, accuracy, timezone: timezone || null };
}

export function validateComponentSetting(input) {
  if (!COMPONENT_KEY.test(String(input.componentKey || ''))) throw new Error('Invalid component key');
  if (!SAFE_LAYOUTS.has(input.layout)) throw new Error('Unsupported layout');
  if (!SAFE_PLACEMENTS.has(input.placement)) throw new Error('Unsupported placement');
  const order = Number(input.order);
  if (!Number.isInteger(order) || order < -1000 || order > 1000) throw new Error('Display order must be -1000–1000');
  const tokens = input.tokens || {};
  if (!tokens || typeof tokens !== 'object' || Array.isArray(tokens)) throw new Error('Style tokens must be an object');
  for (const [key, value] of Object.entries(tokens)) {
    if (!SAFE_STYLE_KEYS.has(key) || !SAFE_STYLE_VALUES[key]?.has(String(value))) throw new Error(`Unsupported style token: ${key}`);
  }
  return { componentKey: input.componentKey, enabled: Boolean(input.enabled), layout: input.layout,
    placement: input.placement, order, tokens };
}

function el(tag, attrs = {}, text = '') {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (key === 'className') node.className = value;
    else if (key === 'checked') node.checked = Boolean(value);
    else if (key === 'value') node.value = value;
    else node.setAttribute(key, value);
  }
  if (text) node.textContent = text;
  return node;
}
function field(label, control) {
  const wrap = el('label', { className: 'thmc-field' });
  wrap.append(el('span', {}, label), control);
  return wrap;
}
function optionList(select, values, selected) {
  for (const value of values) {
    const option = el('option', { value }, value);
    option.selected = value === selected;
    select.append(option);
  }
}
function status(root, message, isError = false) {
  const node = root.querySelector('[data-thmc-status]');
  if (node) {
    node.textContent = message;
    node.dataset.error = isError ? 'true' : 'false';
  }
}

export async function mountManagerControls({
  root, supabase, companyId, actorRole, permissions = [], members = [], teams = [], roles = [], components = [],
  locale = document.documentElement.lang || 'ar', appRoot = document, componentRows = [], membershipId = null, roleId = null
}) {
  if (!root || !supabase || !companyId) throw new Error('Manager controls require a root, Supabase client and company ID');
  let currentComponentRows = Array.isArray(componentRows) ? componentRows : [];
  const allowed = new Set(permissions);
  const canPolicy = allowed.has('attendance.policy.manage');
  const canAttendance = allowed.has('attendance.manage') && ['owner','manager'].includes(actorRole);
  const canCompanyUI = allowed.has('company.ui.configure');
  const canTeamUI = allowed.has('company.ui.configure_team');
  if (!canPolicy && !canAttendance && !canCompanyUI && !canTeamUI) throw new Error('You do not have permission to manage these settings');
  const en = locale === 'en';
  const t = (ar, english) => en ? english : ar;
  root.replaceChildren();
  const panel = el('section', { className: 'thmc-panel', dir: en ? 'ltr' : 'rtl', 'aria-label': t('إعدادات الشركة والفريق','Company and team settings') });
  const style = el('style');
  style.textContent = '.thmc-panel{display:grid;gap:16px;color:var(--text,#173b55);font:inherit}.thmc-card{border:1px solid var(--line,#dce8ee);border-radius:14px;padding:14px;background:var(--surface,#fff)}.thmc-card h3{margin:0 0 12px;font-size:15px}.thmc-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:10px}.thmc-field{display:grid;gap:5px;font-size:12px}.thmc-field input,.thmc-field select{width:100%;min-height:38px;border:1px solid var(--line,#dce8ee);border-radius:9px;padding:8px;background:var(--input-bg,#fff);color:inherit;font:inherit}.thmc-actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.thmc-btn{border:1px solid var(--line,#cbd8df);border-radius:9px;padding:9px 13px;background:var(--button-bg,#eef5f7);color:inherit;font:inherit;cursor:pointer}.thmc-primary{background:#176477;color:#fff;border-color:#176477}.thmc-row{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:9px 0;border-bottom:1px solid var(--line,#e5edf1)}.thmc-row:last-child{border-bottom:0}.thmc-status{font-size:12px;min-height:18px}.thmc-status[data-error=true]{color:#c43b45}.thmc-hint{font-size:11px;color:var(--muted,#718096)}@media(max-width:520px){.thmc-card{padding:11px}.thmc-grid{grid-template-columns:1fr 1fr}}';
  panel.append(style, el('h2', {}, t('إدارة إعدادات الشركة','Company settings')));
  const message = el('p', { className: 'thmc-status', 'data-thmc-status': '' });
  panel.append(message);

  if (canPolicy) {
    const card = el('section', { className: 'thmc-card' });
    card.append(el('h3', {}, t('موقع الشركة ونطاق الحضور','Company location and attendance radius')));
    const grid = el('div', { className: 'thmc-grid' });
    const lat = el('input', { type: 'number', step: 'any', inputmode: 'decimal', required: 'required' });
    const lng = el('input', { type: 'number', step: 'any', inputmode: 'decimal', required: 'required' });
    const radius = el('input', { type: 'number', min: '10', max: '5000', step: '1', required: 'required', value: '70' });
    const accuracy = el('input', { type: 'number', min: '1', max: '1000', step: '1', required: 'required', value: '100' });
    const timezone = el('input', { type: 'text', maxlength: '80', value: 'Africa/Cairo' });
    grid.append(field(t('خط العرض','Latitude'),lat),field(t('خط الطول','Longitude'),lng),
      field(t('نطاق السماح بالمتر','Allowed radius (m)'),radius),field(t('أقصى دقة GPS بالمتر','Maximum GPS accuracy (m)'),accuracy),
      field(t('المنطقة الزمنية','Timezone'),timezone));
    const actions = el('div', { className: 'thmc-actions' });
    const locate = el('button', { type: 'button', className: 'thmc-btn' }, t('تحديد موقعي الحالي','Use current location'));
    const save = el('button', { type: 'button', className: 'thmc-btn thmc-primary' }, t('حفظ موقع الشركة','Save company location'));
    locate.addEventListener('click', () => {
      if (!navigator.geolocation) return status(panel,t('تحديد الموقع غير مدعوم في هذا المتصفح','Geolocation is not supported'),true);
      locate.disabled = true;
      navigator.geolocation.getCurrentPosition(position => {
        lat.value = position.coords.latitude.toFixed(7);
        lng.value = position.coords.longitude.toFixed(7);
        locate.disabled = false;
        status(panel,t('تم تحديد الإحداثيات. راجعها قبل الحفظ.','Coordinates loaded. Review before saving.'));
      }, error => { locate.disabled = false; status(panel,error.message || t('تعذر تحديد الموقع','Unable to get location'),true); },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
    });
    save.addEventListener('click', async () => {
      try {
        save.disabled = true;
        const p = validateOfficePolicy({ latitude:lat.value, longitude:lng.value, radius:radius.value, accuracy:accuracy.value, timezone:timezone.value });
        const { error } = await supabase.rpc('update_company_attendance_policy', {
          p_company_id:companyId,p_latitude:p.latitude,p_longitude:p.longitude,p_radius_m:p.radius,
          p_max_accuracy_m:p.accuracy,p_timezone_name:p.timezone
        });
        if (error) throw error;
        status(panel,t('تم حفظ إعدادات الموقع للشركة.','Company location settings saved.'));
      } catch (error) { status(panel,error.message || t('فشل حفظ الإعدادات','Could not save settings'),true); }
      finally { save.disabled = false; }
    });
    actions.append(locate,save);
    card.append(grid,el('p',{className:'thmc-hint'},t('سيتم تطبيق السياسة على أعضاء الشركة وفق تحقق السيرفر. تحديد الموقع لا يحفظ تلقائياً.','The server applies this policy to company members. Location is not saved until you confirm.')),actions);
    panel.append(card);
    const { data, error } = await supabase.from('company_attendance_policies')
      .select('office_latitude,office_longitude,office_radius_m,max_gps_accuracy_m,timezone_name')
      .eq('company_id',companyId).maybeSingle();
    if (!error && data) {
      lat.value = data.office_latitude ?? ''; lng.value = data.office_longitude ?? '';
      radius.value = data.office_radius_m ?? 70; accuracy.value = data.max_gps_accuracy_m ?? 100;
      timezone.value = data.timezone_name || 'Africa/Cairo';
    } else if (error) status(panel,error.message,true);
  }

  if (canAttendance) {
    const card = el('section',{className:'thmc-card'});
    card.append(el('h3',{},t('إلزام الحضور والانصراف','Attendance requirement')));
    const list = el('div');
    for (const member of members.filter(m => m.status === 'active' && m.role !== 'owner' && !(actorRole === 'manager' && m.role === 'manager'))) {
      const row = el('div',{className:'thmc-row'});
      const info = el('div'); info.append(el('strong',{},member.full_name || member.username || member.id),el('div',{className:'thmc-hint'},member.role || 'employee'));
      const toggle = el('input',{type:'checkbox','aria-label':t('إلزام الحضور','Require attendance')});
      toggle.checked = member.attendance_required !== false;
      toggle.addEventListener('change',async()=>{
        toggle.disabled=true;
        const {error}=await supabase.rpc('set_member_attendance_requirement',{
          p_company_id:companyId,p_target_membership_id:member.id,p_required:toggle.checked,p_reason:null
        });
        if(error){toggle.checked=!toggle.checked;status(panel,error.message,true);}
        else status(panel,t('تم تحديث متطلب الحضور.','Attendance requirement updated.'));
        toggle.disabled=false;
      });
      row.append(info,toggle); list.append(row);
    }
    card.append(list,el('p',{className:'thmc-hint'},t('يمكن للمدير تفعيل أو إيقاف حضور الموظف أو التيم ليدر. القرار النهائي يتحقق منه السيرفر.','Managers can require or exempt employees and team leaders. The server enforces the decision.')));
    panel.append(card);
  }

  if (canCompanyUI || canTeamUI) {
    const card=el('section',{className:'thmc-card'});
    card.append(el('h3',{},t('التحكم في مكونات الواجهة','Interface component controls')));
    const componentSelect=el('select');
    for(const item of components){
      const op=el('option',{value:item.key},en ? (item.label_en || item.key) : (item.label || item.key));
      componentSelect.append(op);
    }
    const enabled=el('input',{type:'checkbox'}); enabled.checked=true;
    const layout=el('select'); optionList(layout,[...SAFE_LAYOUTS],'default');
    const placement=el('select'); optionList(placement,[...SAFE_PLACEMENTS],'dashboard');
    const order=el('input',{type:'number',min:'-1000',max:'1000',step:'1',value:'0'});
    const target=el('select');
    const scopes=canCompanyUI?[['default','','company default']]:[];
    if(canCompanyUI){for(const role of roles)scopes.push(['role',role.id,`role: ${role.name || role.role_key || role.id}`]);for(const m of members)scopes.push(['member',m.id,`member: ${m.full_name || m.username || m.id}`]);for(const team of teams)scopes.push(['team',team.id,`team: ${team.name || team.id}`]);}
    else {for(const team of teams.filter(x=>x.is_mine))scopes.push(['team',team.id,`my team: ${team.name || team.id}`]);}
    for(const [kind,value,label] of scopes){const op=el('option',{value:`${kind}:${value}`},label);target.append(op);}
    const tokenControls={};
    for(const [key,values] of Object.entries(SAFE_STYLE_VALUES)){const select=el('select');optionList(select,['',...values],'');tokenControls[key]=select;}
    const selectedComponent = () => components.find(item => item.key === componentSelect.value);
    const updatePlacementOptions = () => {
      const item = selectedComponent();
      const preferred = item?.placement || (item?.group === 'employee' ? 'employee_home' : 'dashboard');
      placement.value = preferred;
    };
    componentSelect.addEventListener('change', updatePlacementOptions);
    updatePlacementOptions();
    const grid=el('div',{className:'thmc-grid'});
    grid.append(field(t('المكوّن','Component'),componentSelect),field(t('النطاق','Scope'),target),
      field(t('تصنيف موضع العرض','Placement preference'),placement),field(t('شكل العرض','Layout'),layout),field(t('الترتيب','Display order'),order),
      ...Object.entries(tokenControls).map(([key,control])=>field(key,control)));
    const show=el('label',{className:'thmc-field'}); show.append(el('span',{},t('إظهار المكوّن','Show component')),enabled);
    const save=el('button',{type:'button',className:'thmc-btn thmc-primary'},t('حفظ إعدادات الواجهة','Save interface settings'));
    save.addEventListener('click',async()=>{
      try{
        const tokens=Object.fromEntries(Object.entries(tokenControls).filter(([,control])=>control.value).map(([key,control])=>[key,control.value]));
        const chosenComponent = selectedComponent();
        if (chosenComponent?.lockedVisibility && !enabled.checked) throw new Error(t('لا يمكن إخفاء عنصر التنقل الأساسي.','Core navigation surfaces cannot be hidden.'));
        const setting=validateComponentSetting({componentKey:componentSelect.value,enabled:enabled.checked,layout:layout.value,placement:placement.value,order:order.value,tokens});
        const [scopeKind,scopeId]=target.value.split(':');
        if(!scopeKind || (!canCompanyUI && (scopeKind!=='team' || !teams.find(x=>x.id===scopeId)?.is_mine))) throw new Error('Choose an authorized scope. Team leaders can only configure their own team');
        const {error}=await supabase.rpc('set_company_ui_component_setting',{
          p_company_id:companyId,p_component_key:setting.componentKey,p_is_enabled:setting.enabled,
          p_layout_variant:setting.layout,p_style_tokens:setting.tokens,
          p_target_role_id:scopeKind==='role'?scopeId:null,p_target_membership_id:scopeKind==='member'?scopeId:null,p_target_team_id:scopeKind==='team'?scopeId:null,
          p_display_order:setting.order,p_placement:setting.placement
        });
        if(error) throw error;
        const refreshed = await supabase.from('company_ui_component_settings').select('*').eq('company_id',companyId);
        if (refreshed.error) throw refreshed.error;
        currentComponentRows = Array.isArray(refreshed.data) ? refreshed.data : [];
        const freshRegistry = registerTeamHubComponents(appRoot);
        applyCompanyComponentSettings({ root:appRoot, registry:freshRegistry, rows:currentComponentRows, context:{
          membershipId, teamIds:teams.filter(t => t.is_mine).map(t => t.id), roleId:roleId || roles.find(r => r.role_key === actorRole)?.id || null
        }});
        status(panel,t('تم حفظ إعدادات المكوّن وتطبيقها.','Component settings saved and applied.'));
      }catch(error){status(panel,error.message || 'Save failed',true);}
    });
    card.append(grid,show,el('p',{className:'thmc-hint'},t('الإخفاء والإظهار والتنسيق والترتيب تُطبق على المكونات المسجلة. موضع العرض يُحفظ كتفضيل، لكن نقل أقسام النظام الأساسية بين الحاويات غير مفعّل حتى لا تتعطل وظائفها.','Visibility, safe layout and order apply to registered components. Placement is saved as a preference; moving core application sections between containers is intentionally disabled to preserve existing behavior.')),el('div',{className:'thmc-actions'})); card.querySelector('.thmc-actions').append(save);
    panel.append(card);
  }
  root.append(panel);
  let observer = null;
  let appliedComponents = [];
  if ((canCompanyUI || canTeamUI) && Array.isArray(components) && components.length) {
    const registry = registerTeamHubComponents(appRoot);
    const { data: rows, error: rowsError } = await supabase.from('company_ui_component_settings')
      .select('*').eq('company_id', companyId);
    if (rowsError) status(panel, rowsError.message, true);
    else {
      currentComponentRows = Array.isArray(rows) ? rows : currentComponentRows;
      appliedComponents = applyCompanyComponentSettings({ root:appRoot, registry, rows:currentComponentRows, context:{
        membershipId,
        teamIds:teams.filter(t => t.is_mine).map(t => t.id),
        roleId:roleId || roles.find(r => r.role_key === actorRole)?.id || null
      }});
      if (typeof MutationObserver !== 'undefined' && appRoot?.documentElement) {
        observer = new MutationObserver(() => {
          const fresh = registerTeamHubComponents(appRoot);
          applyCompanyComponentSettings({ root:appRoot, registry:fresh, rows:currentComponentRows, context:{
            membershipId:members.find(m => m.is_self)?.id || null,
            teamIds:teams.filter(t => t.is_mine).map(t => t.id),
            roleId:roles.find(r => r.role_key === actorRole)?.id || null
          }});
        });
        observer.observe(appRoot.documentElement, { childList:true, subtree:true });
      }
    }
  }
  return { appliedComponents, unmount(){ if(observer) observer.disconnect(); root.replaceChildren(); } };
}
