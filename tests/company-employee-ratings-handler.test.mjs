import test from "node:test";
import assert from "node:assert/strict";
import {buildCompanyEmployeeRatingsHandler} from "../supabase/functions/company-employee-ratings/handler.mjs";
const ids=Array.from({length:5},(_,i)=>"00000000-0000-4000-8000-"+String(i+1).padStart(12,"0"));
const [actor,company_id,employee_id,request_id,id]=ids;
const rating={id,company_id,employee_id,score:4,feedback:"خاص",created_at:"2026-12-11T10:00:00Z"};
const input={action:"create",company_id,employee_id,request_id,score:4,feedback:"  خاص  "};
function fixture({enabled=true,signed=actor,data=rating,error}={}){
  const calls=[];
  const handle=buildCompanyEmployeeRatingsHandler({enabled:()=>enabled,allowedOrigins:["https://fixture.invalid"],
    getUserClient:auth=>({auth:{async getUser(token){calls.push(["auth",auth,token]);return {data:{user:signed?{id:signed}:null}};}}}),
    getServiceClient:()=>({rpc(name,args){
      calls.push([name,args]);
      return name.startsWith("create")?{async single(){return {data,error};}}:Promise.resolve({data,error});
    }}),
  });
  const request=body=>handle(new Request("https://fixture.invalid",{
    method:"POST",headers:{authorization:"Bearer fixture-token",origin:"https://fixture.invalid"},body:JSON.stringify(body),
  }));
  return {calls,request};
}
test("private ratings gate, verified actor, exact company and minimal create response",async()=>{
  const disabled=fixture({enabled:false});
  assert.equal((await disabled.request(input)).status,403);
  assert.deepEqual(disabled.calls,[]);
  assert.equal((await fixture({signed:null}).request(input)).status,401);
  const h=fixture({data:{...rating,reviewer_id:actor,request_id}});
  const response=await h.request(input);
  assert.equal(response.status,200);
  assert.equal(response.headers.get("Cache-Control"),"no-store");
  assert.deepEqual((await response.json()).rating,rating);
  assert.deepEqual(h.calls,[["auth","Bearer fixture-token","fixture-token"],["create_company_private_employee_rating",{
    p_actor_id:actor,p_company_id:company_id,p_employee_id:employee_id,p_request_id:request_id,p_score:4,p_feedback:"خاص",
  }]]);
  assert.equal((await h.request({...input,actor_id:employee_id})).status,400);
  assert.equal((await fixture({error:{code:"PT409"}}).request(input)).status,409);
});
test("read requests cannot select another employee or return a mismatched company",async()=>{
  const payload={action:"list",company_id,page:0};
  const written={...rating,relationship:"written"};
  const h=fixture({data:[written]});
  assert.deepEqual((await (await h.request(payload)).json()).ratings,[written]);
  assert.deepEqual(h.calls.at(-1),["list_company_private_employee_ratings",{p_actor_id:actor,p_company_id:company_id,p_page:0}]);
  assert.equal((await h.request({...payload,employee_id})).status,400);
  assert.equal((await fixture({data:[{...written,company_id:request_id}]}).request(payload)).status,500);
  assert.equal((await fixture({data:[{...written,relationship:"received"}]}).request(payload)).status,500);
  assert.equal((await fixture({error:{code:"42501"}}).request(payload)).status,403);
});
