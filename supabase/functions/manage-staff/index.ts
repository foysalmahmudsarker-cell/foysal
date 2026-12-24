import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const cors={"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const roles=new Set(["support_agent","order_viewer","catalog_manager","delivery_viewer","finance_viewer"]);
Deno.serve(async req=>{
 if(req.method==="OPTIONS") return new Response("ok",{headers:cors});
 const out=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,"Content-Type":"application/json"}});
 try{
  if(req.method!=="POST") return out({error:"Method not allowed"},405);
  const url=Deno.env.get("SUPABASE_URL"),anon=Deno.env.get("SUPABASE_ANON_KEY"),service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!url||!anon||!service) return out({error:"Server configuration missing"},500);
  const auth=req.headers.get("Authorization")||"";
  if(!auth.startsWith("Bearer ")) return out({error:"Authentication required"},401);
  const caller=createClient(url,anon,{global:{headers:{Authorization:auth}},auth:{persistSession:false}});
  const {data:u,error:ue}=await caller.auth.getUser();
  if(ue||!u.user) return out({error:"Invalid session"},401);
  const {data:owner,error:oe}=await caller.rpc("is_admin");
  if(oe||owner!==true) return out({error:"Owner access required"},403);
  const body=await req.json(),email=String(body.email||"").trim().toLowerCase(),role=String(body.role_key||"support_agent");
  if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return out({error:"Enter a valid email"},400);
  if(!roles.has(role)) return out({error:"Unsupported role"},400);
  const admin=createClient(url,service,{auth:{persistSession:false}});
  const {data:inv,error:ie}=await admin.auth.admin.inviteUserByEmail(email);
  if(ie||!inv.user) return out({error:ie?.message||"Invitation failed"},400);
  const {error:pe}=await admin.from("profiles").upsert({id:inv.user.id,role:"staff",name:email.split("@")[0],is_blocked:false},{onConflict:"id"});
  if(pe){await admin.auth.admin.deleteUser(inv.user.id);return out({error:"Staff profile creation failed: "+pe.message},500);}
  const perms={
   support_agent:{"support.view":true,"support.manage":true,"orders.view":true,"customers.view":true},
   order_viewer:{"orders.view":true,"customers.view":true},
   catalog_manager:{"products.view":true,"products.manage":true,"coupons.manage":true},
   delivery_viewer:{"orders.view":true,"subscriptions.view":true,"customers.view":true},
   finance_viewer:{"orders.view":true,"finance.view":true}
  }[role];
  const {error:se}=await admin.from("staff_permissions").insert({user_id:inv.user.id,role_key:role,permissions:perms,is_active:true,invited_by:u.user.id});
  if(se){await admin.from("profiles").update({role:"customer"}).eq("id",inv.user.id);await admin.auth.admin.deleteUser(inv.user.id);return out({error:"Staff permission setup failed: "+se.message},500);}
  await admin.from("audit_logs").insert({actor_id:u.user.id,actor_email:u.user.email||"",action:"staff_invited",entity:"staff",entity_id:inv.user.id,details:{email,role_key:role}});
  return out({ok:true,email,role_key:role});
 }catch(e){return out({error:e instanceof Error?e.message:"Unexpected error"},500);}
});