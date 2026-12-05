import assert from 'node:assert/strict';
import { validateOfficePolicy, validateComponentSetting, resolveComponentSettings } from '../src/manager-controls.mjs';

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

console.log('Manager controls validation tests passed (office geofence, GPS bounds, timezone, component scope tokens).');
