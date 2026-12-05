(function(){
  const PEOPLE=[];
  for(let i=1;i<=27;i++)PEOPLE.push({profile_id:'p'+i,full_name:i%2?('Mohamed Tarek '+i):('Mohamed Samir '+i),username:'mohamed'+i,headline:i%3?'Sales representative':null,avatar_url:null,job_title:i%2?'Rep':null,company_name:i%4?null:'Acme Co',company_verified:i%4===0,country:'Egypt',department:'Sales'});
  let saved=null;
  const thenable=(v)=>({then:(res)=>res(v),select(){return this},eq(){return this},maybeSingle(){return thenable({data:saved,error:null})},upsert(row){saved=row;return thenable({data:null,error:null})}});
  const table=(name)=>name==='professional_profiles'?thenable({data:null,error:null,count:0}):thenable({data:null,error:null,count:0});
  const client={
    auth:{getSession:async()=>({data:{session:{user:{id:'u1'}}},error:null}),getUser:async()=>({data:{user:{id:'u1'}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
    from:(n)=>table(n),
    rpc:async(fn,a={})=>{if(fn==='list_my_professional_blocks')return {data:[],error:null};window.__rpc=(window.__rpc||[]);window.__rpc.push([fn,a]);const t=(a.p_query||'').toLowerCase();const m=PEOPLE.filter(p=>p.full_name.toLowerCase().includes(t)||p.username.includes(t));return {data:m.slice(a.p_offset,a.p_offset+a.p_limit),error:null};},
    channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},
    functions:{invoke:async()=>({data:null,error:null})},
    storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}
  };
  window.supabase={createClient:()=>client};
})();
