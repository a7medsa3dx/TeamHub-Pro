import assert from 'node:assert/strict';
import { validateOfficePolicy, validateComponentSetting, resolveComponentSettings, applyCompanyComponentSettings, registerTeamHubComponents } from '../src/manager-controls.mjs';

const office = validateOfficePolicy({latitude:'31.201',longitude:'29.902',radius:'70',accuracy:'100',timezone:'Africa/Cairo'});
assert.deepEqual(office,{latitude:31.201,longitude:29.902,radius:70,accuracy:100,timezone:'Africa/Cairo'});
for (const bad of [
  {latitude:'91',longitude:'0',radius:'70',accuracy:'100'},
  {latitude:'0',longitude:'181',radius:'70',accuracy:'100'},
  {latitude:'0',longitude:'0',radius:'9',accuracy:'100'},
  {latitude:'0',longitude:'0',radius:'70',accuracy:'0'},
  {latitude:'0',longitude:'0',radius:'70',accuracy:'100',timezone:'javascript:alert(1)'}
]) assert.throws(()=>validateOfficePolicy(bad));

const ui=validateComponentSetting({componentKey:'sales.summary',enabled:false,layout:'compact',placement:'manager_home',order:'10',tokens:{density:'compact',accent:'turquoise'}});
assert.equal(ui.enabled,false);
assert.equal(ui.order,10);
for(const bad of [
  {componentKey:'<script>',layout:'default',placement:'dashboard',order:0,tokens:{}},
  {componentKey:'valid.key',layout:'giant',placement:'dashboard',order:0,tokens:{}},
  {componentKey:'valid.key',layout:'default',placement:'javascript:',order:0,tokens:{}},
  {componentKey:'valid.key',layout:'default',placement:'dashboard',order:1001,tokens:{}},
  {componentKey:'valid.key',layout:'default',placement:'dashboard',order:0,tokens:{backgroundImage:'url(javascript:alert(1))'}},
  {componentKey:'valid.key',layout:'default',placement:'dashboard',order:0,tokens:{accent:'#fff'}}
]) assert.throws(()=>validateComponentSetting(bad));

const settingRows = [
  {component_key:'sales.summary',is_enabled:true,target_membership_id:null,target_team_id:null,target_role_id:null,display_order:0},
  {component_key:'sales.summary',is_enabled:false,target_membership_id:null,target_team_id:null,target_role_id:'manager-role',display_order:1},
  {component_key:'sales.summary',is_enabled:true,target_membership_id:null,target_team_id:'team-a',target_role_id:null,display_order:2},
  {component_key:'sales.summary',is_enabled:false,target_membership_id:'member-a',target_team_id:null,target_role_id:null,display_order:3}
];
assert.equal(resolveComponentSettings('sales.summary',settingRows,{roleId:'manager-role',teamIds:['team-a'],membershipId:'member-a'}),settingRows[3]);
assert.equal(resolveComponentSettings('sales.summary',settingRows,{roleId:'manager-role',teamIds:['team-a'],membershipId:'other'}),settingRows[2]);
assert.equal(resolveComponentSettings('sales.summary',settingRows,{roleId:'manager-role',teamIds:[],membershipId:'other'}),settingRows[1]);
assert.equal(resolveComponentSettings('sales.summary',settingRows,{roleId:'employee-role',teamIds:[],membershipId:'other'}),settingRows[0]);



function fakeNode() {
  return {
    hidden:false, dataset:{}, style:{}, attributes:{}, parentElement:null,
    setAttribute(key,value){this.attributes[key]=value;},
    getAttribute(key){return this.attributes[key] ?? null;},
    removeAttribute(key){delete this.attributes[key];},
    append(node){node.parentElement=this;this.lastAppended=node;}
  };
}
const componentNode=fakeNode();
const dashboard=fakeNode();
const root={
  querySelector(selector){
    if(selector==='[data-th-placement="dashboard"]') return dashboard;
    if(selector==='[data-th-placement="sidebar"]') return null;
    if(selector==='[data-th-placement="topbar"]') return null;
    if(selector==='[data-th-placement="manager_home"]') return null;
    if(selector==='[data-th-placement="employee_home"]') return null;
    if(selector==='[data-th-placement="section"]') return null;
    if(selector==='[data-th-component-key="sales.summary"]') return componentNode;
    return null;
  }
};
const applied=applyCompanyComponentSettings({
  root, registry:[{key:'sales.summary'}],
  rows:[{component_key:'sales.summary',membership_id:'member-a',is_enabled:false,
    placement:'dashboard',layout_variant:'compact',display_order:7,
    style_tokens:{density:'compact',accent:'turquoise',radius:'medium'}}],
  context:{membershipId:'member-a'}
});
assert.equal(applied.length,1);
assert.equal(applied[0].visible,false);
assert.equal(applied[0].source,'member');
assert.equal(componentNode.hidden,true);
assert.equal(componentNode.attributes['aria-hidden'],'true');
assert.equal(componentNode.dataset.thLayout,'compact');
assert.equal(componentNode.style.order,'7');
assert.equal(componentNode.style.padding,'8px');
assert.equal(componentNode.style.borderRadius,'12px');
assert.equal(componentNode.style['--th-accent'],'#85ced1');
assert.equal(componentNode.parentElement,null);
assert.equal(componentNode.dataset.thPlacement,'dashboard');

// Switching to a workspace with no override restores the original component state.
const restored=applyCompanyComponentSettings({
  root, registry:[{key:'sales.summary'}], rows:[], context:{membershipId:'member-b'}
});
assert.equal(restored[0].source,'registry-default');
assert.equal(componentNode.hidden,false);
assert.equal(componentNode.style.padding,'');
assert.equal(componentNode.style.order,'');
assert.equal(componentNode.dataset.thLayout,undefined);
assert.equal(componentNode.dataset.thPlacement,undefined);\nassert.equal(componentNode.style['--th-accent'],'');



const liveManagerHome = fakeNode();
const liveManagerNav = fakeNode();
const liveEmployeeToday = fakeNode();
const registryRoot = {
  querySelectorAll(selector) {
    if (selector === '#dashboardSection') return [liveManagerHome];
    if (selector === '#mgrSidebar [data-nav="home"]') return [liveManagerNav];
    if (selector === '.emp-tab[data-tab="today"]') return [liveEmployeeToday];
    return [];
  }
};
const registered = registerTeamHubComponents(registryRoot);
assert.ok(registered.some(item => item.key === 'manager.home'));
assert.ok(registered.some(item => item.key === 'manager.nav.home' && item.lockedVisibility));
assert.ok(registered.some(item => item.key === 'employee.today'));
assert.equal(liveManagerHome.dataset.thComponentKey,'manager.home');
assert.equal(liveManagerNav.dataset.thComponentKey,'manager.nav.home');
assert.equal(liveEmployeeToday.dataset.thComponentKey,'employee.today');

const protectedNode=fakeNode();
const protectedApplied=applyCompanyComponentSettings({
  root:{querySelector(selector){return selector==='[data-th-component-key="manager.sidebar"]'?protectedNode:null;}},
  registry:[{key:'manager.sidebar',lockedVisibility:true}],
  rows:[{component_key:'manager.sidebar',is_enabled:false,layout_variant:'default',placement:'sidebar',display_order:0,style_tokens:{}}],
  context:{}
});
assert.equal(protectedApplied[0].visible,true);
assert.equal(protectedNode.hidden,false);

console.log('Manager controls tests passed (geofence, validation, scope precedence, DOM visibility, safe layout/order/styles and protected navigation).');
