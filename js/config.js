// Supabase-koppeling. Laat beide waarden leeg om de demo-modus (opslag in deze browser) te gebruiken.
//
// "Project URL" en de publieke ("publishable"/anon) key staan in Supabase → Project Settings → API.
// Deze publieke key is bedoeld om in de browser te staan; de beveiliging zit in de Row Level Security
// van supabase/schema.sql. Zet hier NOOIT de secret/service_role key neer.
export const SUPABASE_URL = 'https://bwqhvpggtknzvwabrlwa.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_ifdUUxCgExZq2lFkmR2ycg_v1B9Oi7u';

// Publieke sleutel voor pushmeldingen (Web Push, VAPID). De bijbehorende PRIVÉ-sleutel staat alleen als
// secret (VAPID_PRIVATE_KEY) bij de Edge Function "send-push" in Supabase en mag nergens in de code staan.
// Nog leeg: maak een eigen sleutelpaar met `npx web-push generate-vapid-keys`, zet de PUBLIEKE sleutel hier en de
// privésleutel als secret in Supabase. Zolang dit leeg is, staan pushmeldingen uit en blijft de rest gewoon werken.
export const VAPID_PUBLIC_KEY = 'BLH2PTIcfxnoLI4H0SwU6IkViA4jFhJe2SLKVxan8g32hiJiBgPxeklRp-pIH_42oXCwjyPZPooS1ahs1lNYlT4';
