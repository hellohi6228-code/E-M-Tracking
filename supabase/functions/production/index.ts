import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';

declare const Deno: any;

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type'
};

Deno.serve(async (req: any) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    // Get Energy Nodes
    const { data: nodes, error } = await supabase
      .from('nodes')
      .select('*')
      .eq('category', 'energy')
      .neq('type', 'root');

    if (error) throw error;

    let processed = 0;
    const timestamp = new Date().toISOString();

    const parseNum = (val: any) => {
      if (val === undefined || val === null || val === '') return 0;
      const str = String(val).replace(/,/g, '').replace(/[^\d.-]/g, '');
      return parseFloat(str) || 0;
    };

    for (const node of nodes) {
      const inputs = node.properties?.inputs || {};
      
      // Extract values checking multiple possible keys
      const rawPower = inputs['power_kw'] || inputs['motor_power_kw'] || inputs['hvac_kw'] || inputs['lighting_kw'] || inputs['power'] || '0';
      const rawHours = inputs['operating_hours_day'] || inputs['operating_hours'] || inputs['runtime'] || '0';
      const rawKwh = inputs['kwh_per_day'] || inputs['kwh'] || '0';

      let powerKw = parseNum(rawPower);
      let operatingHours = parseNum(rawHours);
      let directKwh = parseNum(rawKwh);
      let energy = 0;

      // Calculation Priority:
      // 1. Direct kWh input overrides everything.
      // 2. Power * Time
      
      if (directKwh > 0) {
        energy = directKwh;
        if (operatingHours === 0) operatingHours = 24; // Default for display
      } else if (powerKw > 0) {
        if (operatingHours > 0) {
            energy = powerKw * operatingHours;
        } else {
            // If we have power but no hours, assume 0 energy (machine off)
            energy = 0;
        }
      }

      // Write result
      await supabase.from('production_data').insert({
        node_id: node.id,
        timestamp: timestamp,
        energy_kwh: energy,
        runtime_hours: operatingHours,
        units_produced: 0,
        cost_usd: energy * 0.15, // Simple assumption: $0.15/kWh
        properties: {
          source: 'calc_v6_robust',
          power_kw: powerKw,
          hours_day: operatingHours
        }
      });

      processed++;
    }

    return new Response(JSON.stringify({ success: true, processed }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' }
    });

  } catch (err: any) {
    return new Response(JSON.stringify({ error: err.message }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500
    });
  }
});