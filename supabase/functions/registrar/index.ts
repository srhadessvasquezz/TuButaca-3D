/**
 * registrar — Edge Function de Supabase.
 *
 * Recibe { device, nombre } desde la app, valida el nombre (1 a 10 caracteres,
 * sin espacios de más ni símbolos raros) y lo guarda en la tabla `visitantes`
 * con la huella sha256 del dispositivo. Después, la función SQL `reservar`
 * usa ese nombre para apartar butacas: así el nombre se escribe una sola vez.
 *
 * Responde { ok: true, nombre } o { ok: false, error: 'nombre' | 'dispositivo' | 'servidor' }.
 */
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const responder = (cuerpo: unknown, estado = 200) =>
  new Response(JSON.stringify(cuerpo), { status: estado, headers: { ...CORS, 'Content-Type': 'application/json' } });

/** Huella sha256 en hexadecimal (igual que la usa la base de datos). */
async function huella(texto: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return responder({ ok: false, error: 'metodo' }, 405);

  let datos: { device?: string; nombre?: string };
  try {
    datos = await req.json();
  } catch {
    return responder({ ok: false, error: 'nombre' }, 400);
  }

  // Limpia el nombre: quita espacios repetidos y caracteres de control.
  const nombre = String(datos.nombre ?? '').replace(/[\u0000-\u001f<>]/g, '').replace(/\s+/g, ' ').trim();
  const device = String(datos.device ?? '');
  if ([...nombre].length < 1 || [...nombre].length > 10) return responder({ ok: false, error: 'nombre' }, 400);
  if (device.length < 8 || device.length > 100) return responder({ ok: false, error: 'dispositivo' }, 400);

  const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const { error } = await supabase
    .from('visitantes')
    .upsert({ device_id: await huella(device), nombre }, { onConflict: 'device_id' });

  if (error) return responder({ ok: false, error: 'servidor' }, 500);
  return responder({ ok: true, nombre });
});
