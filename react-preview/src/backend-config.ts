// A separate, explicit Staging build. Wrong target/credentials/origin fails closed.
// VITE_ variables are public client configuration only. Never put a secret/service-role key here.
const mode=import.meta.env.VITE_OURWISHLIST_BACKEND;
const stagingUrl="https://sjdypwutolbovmjkmcas.supabase.co";
const hostname=location.hostname;
const loopback=["127.0.0.1","localhost","[::1]"].includes(hostname);
const configuredStagingUrl=import.meta.env.VITE_OURWISHLIST_STAGING_SUPABASE_URL;
const stagingKey=import.meta.env.VITE_OURWISHLIST_STAGING_SUPABASE_KEY;
const configuredOrigin=import.meta.env.VITE_OURWISHLIST_STAGING_ORIGIN;
function publicKey(value:unknown){
  if(typeof value!=="string")return false;
  if(/^sb_publishable_[A-Za-z0-9_-]{20,}$/.test(value))return true;
  // Legacy public anon JWT only. A decoded JWT is not proof of authenticity; the
  // explicitly selected Staging server verifies it. Reject service_role/other refs.
  try{
    const segments=value.split("."); if(segments.length!==3)return false;
    const payload=JSON.parse(atob(segments[1].replace(/-/g,"+").replace(/_/g,"/")));
    return payload.role==="anon"&&payload.ref==="sjdypwutolbovmjkmcas";
  }catch{return false;}
}
const explicitOrigin=typeof configuredOrigin==="string"&&configuredOrigin===location.origin
  && hostname!=="tomik312.github.io"
  && (location.protocol==="https:"||(loopback&&location.protocol==="http:"));
export const stagingBackend=mode==="staging"&&configuredStagingUrl===stagingUrl&&explicitOrigin&&publicKey(stagingKey);
export const localFixtureBackend=mode==="fixture"&&loopback&&["https:","http:"].includes(location.protocol);
export const stagingOrLocalFixture=stagingBackend||localFixtureBackend;
type Backend={url:string;key:string;options?:{auth:{storageKey:string}}};
export function resolveBackend(production:Backend):Backend{
  if(mode===undefined||mode==="production"||mode==="")return production;
  if(stagingBackend)return {url:stagingUrl,key:stagingKey!,options:{auth:{storageKey:"ourwishlist-staging-auth-v1"}}};
  if(localFixtureBackend)return {url:location.origin,key:"local-only-fixture-key",options:{auth:{storageKey:"ourwishlist-local-fixture-auth-v1"}}};
  // This includes unknown mode. Never fall back to the production project.
  throw new Error("Сборка тестового стенда: неверная конфигурация подключения.");
}
