(function(){
  const PEOPLE=[];\n  const BLOCKED=new Set();
  for(let i=1;i<=27;i++)PEOPLE.push({profile_id:'p'+i,full_name:i%2?('Mohamed Tarek '+i):('Mohamed Samir '+i),username:'mohamed'+i,headline:i%3?'Sales representative':null,avatar_url:null,job_title:i%2?'Rep':null,company_name:i%4?null:'Acme Co',company_verified:i%4===0,country:'Egypt',department:'Sales'});
  let saved=null;
  const thenable=(v)=>({then:(res)=>res(v),select(){return this},eq(){return this},maybeSingle(){return thenable({data:saved,error:null})},upsert(row){saved=row;return thenable({data:null,error:null})}});
  const table=(name)=>{
    if(name==='company_memberships')return thenable({data:[{company_id:'c1',companies:{id:'c1',display_name:'Acme Co',visibility:'public',status:'active'}}],error:null});
    const t=thenable({data:null,error:null,count:0});
    t.insert=(row)=>{if(name==='user_blocks')BLOCKED.add(row.blocked_id);return thenable({data:null,error:null})};
    t.delete=()=>{const filter={};return {eq(k,v){filter[k]=v;if(k==='blocked_id')BLOCKED.delete(v);return this},then(resolve){return resolve({data:null,error:null})}}};
    return t;
  };
  const client={
    auth:{getSession:async()=>({data:{session:{user:{id:'u1'}}},error:null}),getUser:async()=>({data:{user:{id:'u1'}},error:null}),onAuthStateChange:()=>({data:{subscription:{unsubscribe(){}}}})},
    from:(n)=>table(n),
    rpc:async(fn,a={})=>{if(fn==='list_my_professional_blocks')return {data:PEOPLE.filter(p=>BLOCKED.has(p.profile_id)).map(p=>({blocked_id:p.profile_id,full_name:p.full_name,username:p.username})),error:null};window.__rpc=(window.__rpc||[]);window.__rpc.push([fn,a]);const t=(a.p_query||'').toLowerCase();const m=PEOPLE.filter(p=>!BLOCKED.has(p.profile_id)&&(p.full_name.toLowerCase().includes(t)||p.username.includes(t)));return {data:m.slice(a.p_offset,a.p_offset+a.p_limit),error:null};},
    channel:()=>({on(){return this},subscribe(){return this}}),removeChannel(){},
    functions:{invoke:async()=>({data:null,error:null})},
    storage:{from:()=>({getPublicUrl:()=>({data:{publicUrl:''}})})}
  };
  window.supabase={createClient:()=>client};
})();
