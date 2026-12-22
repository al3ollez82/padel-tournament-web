// Backend settings.
window.PADEL_CONFIG = {
  // --- Supabase: read by services/supabase.js ------------------------------------------------
  // Dashboard > Project Settings > API. The anon key is public by design; NEVER paste the service_role key here.
    supabaseUrl: 'https://xqkklqtxracqwwtqmgxp.supabase.co',          // e.g. 'https://abcdxyz.supabase.co'
    supabaseAnonKey: 'sb_publishable_XW3QY9JLucqwhWrXTN3Yrw_HX6N_oPx',      // e.g. 'eyJhbGciOi...'

    // 26de: only when the server functions run in Azure: their address, e.g. 'https://jvt-server.xxxx.uaenorth.azurecontainerapps.io'.
    // Empty = they run in Supabase (supabaseUrl above). See docs/AZURE_MIGRATION.md.
    apiUrl: '',

    instagramUrl: 'https://www.instagram.com/jvt.padel.lovers?rpxt=NWJha2g2Z2o1a3E2',

    // --- League pages for players: true = players see the League menu, dashboard cards and pages; false = organizers only.
    leagueForPlayers: false,

  // --- Google Sheets / Apps Script: read by the current store.js (until you switch over) -----
  // Leave empty to start in demo mode (data stays in each visitor's own browser).
  sheetsUrl: ''   // e.g. 'https://script.google.com/macros/s/AKfycb.../exec'
};
