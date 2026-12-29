// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2025-2026 INDOTEC LIMITED (https://indoorstep.org)
/* IndoorStep Global i18n Module (12 Global Languages + Arabic RTL + Cultural Floor Labels + Offline Voice)
 * Architecture:
 *   - Wire IndoorStep codes (FRPAR-N055-W398-82-D2:C42) ALWAYS remain universal ASCII (dir="ltr")
 *   - All UI chrome, 3D directions, floor conventions, plaque warnings & guest messages auto-localize
 *     from navigator.language, ?lang=, or user selection — 100% offline with zero dependencies.
 */
(function (root) {
  "use strict";

  const STORAGE_KEY = "indoorstep_lang_v1";

  const LANGUAGES = [
    { code: "en",    short: "EN",    name: "English (Metric)",   bcp47: "en-GB", rtl: false, units: "metric"   },
    { code: "en-US", short: "EN·US", name: "English (US · ft)",  bcp47: "en-US", rtl: false, units: "imperial" },
    { code: "es",    short: "ES",    name: "Español",            bcp47: "es-ES", rtl: false, units: "metric"   },
    { code: "fr",    short: "FR",    name: "Français",           bcp47: "fr-FR", rtl: false, units: "metric"   },
    { code: "de",    short: "DE",    name: "Deutsch",            bcp47: "de-DE", rtl: false, units: "metric"   },
    { code: "pt",    short: "PT",    name: "Português",          bcp47: "pt-BR", rtl: false, units: "metric"   },
    { code: "it",    short: "IT",    name: "Italiano",           bcp47: "it-IT", rtl: false, units: "metric"   },
    { code: "ja",    short: "日本語", name: "日本語",              bcp47: "ja-JP", rtl: false, units: "metric"   },
    { code: "ko",    short: "한국어", name: "한국어",              bcp47: "ko-KR", rtl: false, units: "metric"   },
    { code: "zh",    short: "中文",   name: "简体中文",            bcp47: "zh-CN", rtl: false, units: "metric"   },
    { code: "zh-TW", short: "繁體",   name: "繁體中文",            bcp47: "zh-TW", rtl: false, units: "metric"   },
    { code: "ar",    short: "العربية",name: "العربية",            bcp47: "ar-SA", rtl: true,  units: "metric"   },
    { code: "tr",    short: "TR",    name: "Türkçe",             bcp47: "tr-TR", rtl: false, units: "metric"   },
    { code: "id",    short: "ID",    name: "Bahasa Indonesia",   bcp47: "id-ID", rtl: false, units: "metric"   }
  ];

  const LANG_META = {};
  LANGUAGES.forEach(function (l) { LANG_META[l.code] = l; });

  // === INDOORSTEP_I18N_STRINGS_START ===
  const STRINGS = {
    en: {
      // Dock & Search
      nav_arrival: "Arrival Kit",
      nav_studio: "Studio",
      nav_about: "About ↗",
      search_ph: "Search stores, toilets, exits, cafes…",
      btn_go: "Go",
      mode_radar: "Offline Radar",
      mode_street: "Street Map",
      mode_sat: "Satellite",
      // Receiver & Sheet
      shared_pin: "Shared Pin",
      ready_nav: "Ready to navigate",
      edit_my_pin: "Edit / My Pin",
      seg_global: "Global (15)",
      seg_local: "Local (10)",
      floor_ph: "Floor",
      floor_2d: "No floor",
      floor_u0: "U0 (Ground Floor)",
      floor_u05: "U0.5 (Mezzanine)",
      floor_u1: "U1 (Up 1 Floor)",
      floor_u2: "U2 (Up 2 Floors)",
      floor_u3: "U3 (Up 3 Floors)",
      floor_u4: "U4 (Up 4 Floors)",
      floor_d05: "D0.5 (Lower Ground)",
      floor_d1: "D1 (Down 1 Floor)",
      floor_d2: "D2 (Down 2 Floors)",
      floor_d25: "D2.5 (Down 2.5 Floors)",
      floor_d3: "D3 (Down 3 Floors)",
      spot_ph: "Optional text",
      in_city: "in {city}",
      sq_3m: "3.33 m square",
      sq_3m_imp: "11 ft square",
      unverified_note: "Unverified note:",
      delivery_note: "Delivery Note",
      area_dir_empty: "🏛 Building & Area Directory — Browse or Submit QR",
      area_dir_open: "Open",
      area_dir_add: "+ Add",
      act_copy: "Copy",
      act_scan: "Scan QR",
      act_history: "History",
      act_qr: "My QR",
      act_share: "Share",
      install_offline: "Install Offline App",
      // Target / Route bar
      going_to: "Going to: {target}",
      tb_switch: "Switch",
      tb_gps: "GPS",
      tb_scan: "Scan",
      tb_guide: "Guide",
      tb_next_hint: "Step 2: Tap Scan (indoors) or GPS (outdoors) to start directions",
      tb_walk_preview: "Walk preview (Step 1 → Final): ",
      tb_next_stop: "Next ({stop}): ",
      tb_at_step: "📍 At Step {n} ⇄",
      tb_to_step1: "🚗 Going to Step 1 ⇄",
      tb_drive_step1: "Drive to Step 1 ↗",
      tb_indoor_locked: "🔒 Indoor QR Locked",
      tb_outdoor_live: "📡 Outdoor GPS Live",
      // 3D Wayfinding modal
      wf_title: "3D Guide",
      wf_here: "You Are Here",
      wf_to: "Going To",
      wf_arrived: "✓ YOU HAVE ARRIVED!",
      wf_look_sign: "Look for painted sign",
      wf_stepfree: "♿ Step-Free (Lifts only, no stairs/escalators)",
      wf_scan_next: "Scan Next QR",
      wf_view_route: "View Route",
      wf_end_trip: "End Trip",
      wf_open_maps: "Open Target in Apple / Google Maps ↗",
      wf_voice: "🔊 Speak",
      wf_voice_stop: "🔇 Stop",
      wf_orbit_hint: "Drag to orbit 3D",
      wf_steps_hdr: "{steps}-Step Walk ({stops} along the way):",
      wf_step_go: "Go to {dest}:",
      // Scan modal
      scan_title: "Scan Nearby IndoorStep QR",
      scan_nav: "Navigate",
      scan_stack: "Stack Stops (Multi-Scan)",
      scan_sub: "Point at any pillar, lift, or doorway plaque to lock your exact position (0 m error) offline.",
      scan_lock: "Lock",
      scan_photo: "Scan Photo",
      scan_nfc: "📡 Tap NFC Plaque",
      // QR modal
      qr_spot: "This Spot QR",
      qr_route: "Route QR (Here → Dest.)",
      qr_sub: "Scan with any phone camera — generated 100% offline",
      qr_copy_link: "Copy Link",
      qr_share_card: "Share / Save Printable PNG Card",
      qr_dl_png: "Download PNG Card",
      qr_dl_svg: "Download Vector SVG",
      qr_copy_img: "Copy QR Image",
      qr_print: "Print Door Plaque",
      qr_done: "Done",
      // Compass modal
      cmp_title: "Offline Compass Guide",
      cmp_waiting: "Waiting for GPS...",
      cmp_hint: "Outdoor GPS only (requires sky view) — indoors or in basements, use Scan QR instead (zero GPS needed).",
      cmp_open_maps: "Open Outdoor Directions in Maps ↗",
      cmp_close: "Close Compass",
      // History modal
      hist_title: "History & Route Stack",
      hist_sub: "Tap Go Here for instant directions, or tap + Step on multiple spots to stack a Step 1 → Step 2 → Final route.",
      hist_active: "Active Route",
      hist_save: "+ Save",
      hist_clear: "Clear",
      // Anti-tamper Trust banners
      trust_verified: "✓ Verified Venue Plaque ({venue}) — cryptographically signed offline.",
      trust_tampered: "⚠ WARNING: Tampered or fake QR signature! Do not trust this sticker.",
      trust_jump: "⚠ Location jump detected ({dist}) — check physical wall sign carefully.",
      // Guest Arrival Message Builder
      gm_header: "📍 Exact Arrival Directions ({name})",
      gm_step: "Step {n}",
      gm_floor: "Floor {floor}",
      gm_note: "Note: {note}",
      gm_cta: "Open 1-tap map & offline indoor compass (auto-translates on your phone):",
      gm_footer: "Works offline in garages & stairwells — no app install needed."
    },
    "en-US": {
      floor_u0: "U0 (1st Floor / Ground)",
      floor_d05: "D0.5 (Lower Lobby)",
      sq_3m: "11 ft square",
      wf_stepfree: "♿ Step-Free (Lifts only, no stairs/escalators)"
    },
    es: {
      nav_arrival: "Guía de Llegada",
      nav_studio: "Estudio",
      nav_about: "Acerca de ↗",
      search_ph: "Buscar calle, lugar, ciudad, código o GPS...",
      btn_go: "Ir",
      mode_radar: "Radar sin conexión",
      mode_street: "Mapa",
      mode_sat: "Satélite",
      shared_pin: "Pin compartido",
      ready_nav: "Listo para navegar",
      edit_my_pin: "Editar / Mi Pin",
      seg_global: "Global (15)",
      seg_local: "Local (10)",
      floor_ph: "Planta",
      floor_2d: "Sin planta",
      floor_u0: "U0 (Planta baja)",
      floor_u05: "U0.5 (Entresuelo)",
      floor_u1: "U1 (Subir 1 planta)",
      floor_u2: "U2 (Subir 2 plantas)",
      floor_u3: "U3 (Subir 3 plantas)",
      floor_u4: "U4 (Subir 4 plantas)",
      floor_d05: "D0.5 (Semisótano)",
      floor_d1: "D1 (Bajar 1 planta)",
      floor_d2: "D2 (Bajar 2 plantas)",
      floor_d25: "D2.5 (Bajar 2,5 plantas)",
      floor_d3: "D3 (Bajar 3 plantas)",
      spot_ph: "Texto opcional",
      in_city: "en {city}",
      sq_3m: "cuadro de 3,33 m",
      unverified_note: "Nota sin verificar:",
      delivery_note: "Nota de entrega",
      area_dir_empty: "🏛 Directorio del edificio — Ver o enviar QR",
      area_dir_open: "Abrir",
      area_dir_add: "+ Añadir",
      act_copy: "Copiar",
      act_scan: "Escanear QR",
      act_history: "Historial",
      act_qr: "Mi QR",
      act_share: "Compartir",
      install_offline: "Instalar app sin conexión",
      going_to: "Destino: {target}",
      tb_switch: "Cambiar",
      tb_gps: "GPS",
      tb_scan: "Escanear",
      tb_guide: "Guía",
      tb_next_hint: "Paso 2: Pulsa Escanear (interior) o GPS (exterior) para iniciar",
      tb_walk_preview: "Vista previa a pie (Paso 1 → Final): ",
      tb_next_stop: "Siguiente ({stop}): ",
      tb_at_step: "📍 En Paso {n} ⇄",
      tb_to_step1: "🚗 Rumbo al Paso 1 ⇄",
      tb_drive_step1: "Conducir al Paso 1 ↗",
      tb_indoor_locked: "🔒 QR interior fijado",
      tb_outdoor_live: "📡 GPS exterior activo",
      wf_title: "Guía 3D",
      wf_here: "Estás aquí",
      wf_to: "Destino",
      wf_arrived: "✓ ¡HAS LLEGADO!",
      wf_look_sign: "Busca este cartel",
      wf_stepfree: "♿ Sin escaleras / Accesible",
      wf_scan_next: "Escanear siguiente QR",
      wf_view_route: "Ver ruta",
      wf_end_trip: "Terminar",
      wf_open_maps: "Abrir destino en Apple / Google Maps ↗",
      wf_voice: "🔊 Voz",
      wf_voice_stop: "🔇 Parar",
      wf_orbit_hint: "Arrastra para girar 3D",
      wf_steps_hdr: "Ruta a pie en {steps} tramos:",
      wf_step_go: "Ve a {dest}:",
      scan_title: "Escanear QR de IndoorStep",
      scan_nav: "Navegar",
      scan_stack: "Apilar paradas",
      scan_sub: "Apunta a cualquier placa de pilar, ascensor o puerta para fijar tu posición exacta sin conexión.",
      scan_lock: "Fijar",
      scan_photo: "Escanear foto",
      scan_nfc: "📡 Tocar placa NFC",
      qr_spot: "QR de este punto",
      qr_route: "QR de ruta",
      qr_sub: "Escanea con cualquier cámara — generado 100% sin conexión",
      qr_copy_link: "Copiar enlace",
      qr_share_card: "Compartir / Guardar tarjeta PNG",
      qr_dl_png: "Descargar PNG",
      qr_dl_svg: "Descargar SVG",
      qr_copy_img: "Copiar imagen QR",
      qr_print: "Imprimir placa",
      qr_done: "Listo",
      cmp_title: "Brújula sin conexión",
      cmp_waiting: "Esperando GPS...",
      cmp_hint: "Solo GPS exterior — en interiores o garajes usa Escanear QR (sin GPS).",
      cmp_open_maps: "Abrir ruta exterior en Maps ↗",
      cmp_close: "Cerrar brújula",
      hist_title: "Historial y ruta",
      hist_sub: "Pulsa Ir aquí para navegar, o + Paso en varios puntos para encadenar una ruta.",
      hist_active: "Ruta activa",
      hist_save: "+ Guardar",
      hist_clear: "Limpiar",
      trust_verified: "✓ Placa oficial verificada ({venue}) — firmada sin conexión.",
      trust_tampered: "⚠ ALERTA: ¡Firma QR alterada o falsa! No confíes en esta pegatina.",
      trust_jump: "⚠ Salto de ubicación detectado ({dist}) — comprueba el cartel físico.",
      gm_header: "📍 Instrucciones exactas de llegada ({name})",
      gm_step: "Paso {n}",
      gm_floor: "Planta {floor}",
      gm_note: "Nota: {note}",
      gm_cta: "Abre el mapa en 1 toque y brújula interior sin conexión:",
      gm_footer: "Funciona sin señal en garajes y escaleras — sin instalar ninguna app."
    },
    fr: {
      nav_arrival: "Lien d'arrivée",
      nav_studio: "Studio",
      nav_about: "À propos ↗",
      search_ph: "Rue, lieu, ville, code IndoorStep ou GPS...",
      btn_go: "Aller",
      mode_radar: "Radar hors ligne",
      mode_street: "Plan",
      mode_sat: "Satellite",
      shared_pin: "Point partagé",
      ready_nav: "Prêt à guider",
      edit_my_pin: "Modifier / Mon Pin",
      seg_global: "Global (15)",
      seg_local: "Local (10)",
      floor_ph: "Étage",
      floor_2d: "Sans étage",
      floor_u0: "U0 (Rez-de-chaussée)",
      floor_u05: "U0.5 (Mezzanine)",
      floor_u1: "U1 (+1 étage)",
      floor_u2: "U2 (+2 étages)",
      floor_u3: "U3 (+3 étages)",
      floor_u4: "U4 (+4 étages)",
      floor_d05: "D0.5 (Rez-de-jardin)",
      floor_d1: "D1 (-1 étage)",
      floor_d2: "D2 (-2 étages)",
      floor_d25: "D2.5 (-2,5 étages)",
      floor_d3: "D3 (-3 étages)",
      spot_ph: "Repère optionnel",
      in_city: "à {city}",
      sq_3m: "carré de 3,33 m",
      unverified_note: "Note non vérifiée :",
      delivery_note: "Note livreur",
      area_dir_empty: "🏛 Annuaire du bâtiment — Voir ou ajouter un QR",
      area_dir_open: "Ouvrir",
      area_dir_add: "+ Ajouter",
      act_copy: "Copier",
      act_scan: "Scanner QR",
      act_history: "Historique",
      act_qr: "Mon QR",
      act_share: "Partager",
      install_offline: "Installer l'app hors ligne",
      going_to: "Destination : {target}",
      tb_switch: "Changer",
      tb_gps: "GPS",
      tb_scan: "Scanner",
      tb_guide: "Guide",
      tb_next_hint: "Étape 2 : Appuyez sur Scanner (intérieur) ou GPS (extérieur)",
      tb_walk_preview: "Aperçu à pied (Étape 1 → Fin) : ",
      tb_next_stop: "Suivant ({stop}) : ",
      tb_at_step: "📍 À l'étape {n} ⇄",
      tb_to_step1: "🚗 Vers l'étape 1 ⇄",
      tb_drive_step1: "Conduire vers l'étape 1 ↗",
      tb_indoor_locked: "🔒 QR intérieur verrouillé",
      tb_outdoor_live: "📡 GPS extérieur actif",
      wf_title: "Guide 3D",
      wf_here: "Vous êtes ici",
      wf_to: "Destination",
      wf_arrived: "✓ VOUS ÊTES ARRIVÉ !",
      wf_look_sign: "Repérez ce panneau",
      wf_stepfree: "♿ Sans marches / PMR",
      wf_scan_next: "Scanner le QR suivant",
      wf_view_route: "Voir l'itinéraire",
      wf_end_trip: "Terminer",
      wf_open_maps: "Ouvrir dans Apple / Google Maps ↗",
      wf_voice: "🔊 Audio",
      wf_voice_stop: "🔇 Stop",
      wf_orbit_hint: "Glisser pour pivoter 3D",
      wf_steps_hdr: "Parcours à pied en {steps} étapes :",
      wf_step_go: "Aller à {dest} :",
      scan_title: "Scanner un QR IndoorStep",
      scan_nav: "Naviguer",
      scan_stack: "Empiler les étapes",
      scan_sub: "Visez une plaque de pilier, d'ascenseur ou de porte pour fixer votre position hors ligne.",
      scan_lock: "Fixer",
      scan_photo: "Scanner photo",
      scan_nfc: "📡 Badge NFC",
      qr_spot: "QR de ce point",
      qr_route: "QR d'itinéraire",
      qr_sub: "Scannable par tout téléphone — généré 100% hors ligne",
      qr_copy_link: "Copier le lien",
      qr_share_card: "Partager / Enregistrer carte PNG",
      qr_dl_png: "Télécharger PNG",
      qr_dl_svg: "Télécharger SVG",
      qr_copy_img: "Copier l'image QR",
      qr_print: "Imprimer plaque",
      qr_done: "Fermer",
      cmp_title: "Boussole hors ligne",
      cmp_waiting: "En attente du GPS...",
      cmp_hint: "GPS extérieur uniquement — en intérieur ou parking, utilisez Scanner QR.",
      cmp_open_maps: "Ouvrir l'itinéraire dans Maps ↗",
      cmp_close: "Fermer",
      hist_title: "Historique et itinéraire",
      hist_sub: "Appuyez sur Y aller ou empilez plusieurs étapes pour créer un trajet complet.",
      hist_active: "Itinéraire actif",
      hist_save: "+ Sauver",
      hist_clear: "Effacer",
      trust_verified: "✓ Plaque officielle vérifiée ({venue}) — signée hors ligne.",
      trust_tampered: "⚠ ALERTE : Signature QR falsifiée ! Ne faites pas confiance à cet autocollant.",
      trust_jump: "⚠ Saut de position détecté ({dist}) — vérifiez la plaque murale.",
      gm_header: "📍 Instructions d'arrivée précises ({name})",
      gm_step: "Étape {n}",
      gm_floor: "Étage {floor}",
      gm_note: "Note : {note}",
      gm_cta: "Ouvrez la carte en 1 clic et la boussole intérieure hors ligne :",
      gm_footer: "Fonctionne hors ligne dans les parkings et escaliers — sans installer d'application."
    },
    de: {
      nav_arrival: "Anreise-Link",
      nav_studio: "Studio",
      nav_about: "Über uns ↗",
      search_ph: "Straße, Ort, Stadt, IndoorStep oder GPS...",
      btn_go: "Los",
      mode_radar: "Offline-Radar",
      mode_street: "Karte",
      mode_sat: "Satellit",
      shared_pin: "Geteilter Pin",
      ready_nav: "Bereit zur Navigation",
      edit_my_pin: "Bearbeiten / Mein Pin",
      seg_global: "Global (15)",
      seg_local: "Lokal (10)",
      floor_ph: "Etage",
      floor_2d: "Ohne Etage",
      floor_u0: "U0 (Erdgeschoss)",
      floor_u05: "U0.5 (Zwischengeschoss)",
      floor_u1: "U1 (1 Etage hoch)",
      floor_u2: "U2 (2 Etagen hoch)",
      floor_u3: "U3 (3 Etagen hoch)",
      floor_u4: "U4 (4 Etagen hoch)",
      floor_d05: "D0.5 (Tiefparterre)",
      floor_d1: "D1 (1 Etage runter)",
      floor_d2: "D2 (2 Etagen runter)",
      floor_d25: "D2.5 (2,5 Etagen runter)",
      floor_d3: "D3 (3 Etagen runter)",
      spot_ph: "Optionaler Text",
      in_city: "in {city}",
      sq_3m: "3,33-m-Quadrat",
      unverified_note: "Ungeprüfter Hinweis:",
      delivery_note: "Lieferhinweis",
      area_dir_empty: "🏛 Gebäudeverzeichnis — QR suchen oder melden",
      area_dir_open: "Öffnen",
      area_dir_add: "+ Neu",
      act_copy: "Kopieren",
      act_scan: "QR scannen",
      act_history: "Verlauf",
      act_qr: "Mein QR",
      act_share: "Teilen",
      install_offline: "Offline-App installieren",
      going_to: "Ziel: {target}",
      tb_switch: "Wechseln",
      tb_gps: "GPS",
      tb_scan: "Scannen",
      tb_guide: "Guide",
      tb_next_hint: "Schritt 2: QR scannen (innen) oder GPS tippen (außen)",
      tb_walk_preview: "Fußweg-Vorschau (Schritt 1 → Ziel): ",
      tb_next_stop: "Nächster Halt ({stop}): ",
      tb_at_step: "📍 Bei Schritt {n} ⇄",
      tb_to_step1: "🚗 Zu Schritt 1 ⇄",
      tb_drive_step1: "Zu Schritt 1 fahren ↗",
      tb_indoor_locked: "🔒 Indoor-QR fixiert",
      tb_outdoor_live: "📡 Live-GPS aktiv",
      wf_title: "3D-Guide",
      wf_here: "Sie sind hier",
      wf_to: "Ziel",
      wf_arrived: "✓ SIE HABEN IHR ZIEL ERREICHT!",
      wf_look_sign: "Achten Sie auf Schild",
      wf_stepfree: "♿ Stufenfrei / Barrierefrei",
      wf_scan_next: "Nächsten QR scannen",
      wf_view_route: "Route anzeigen",
      wf_end_trip: "Beenden",
      wf_open_maps: "Ziel in Apple / Google Maps öffnen ↗",
      wf_voice: "🔊 Vorlesen",
      wf_voice_stop: "🔇 Stopp",
      wf_orbit_hint: "Ziehen zum 3D-Drehen",
      wf_steps_hdr: "Fußweg in {steps} Etappen:",
      wf_step_go: "Weiter zu {dest}:",
      scan_title: "IndoorStep-QR scannen",
      scan_nav: "Navigieren",
      scan_stack: "Stopps stapeln",
      scan_sub: "Auf eine Pfeiler-, Aufzug- oder Türplakette richten für exakte Offline-Position.",
      scan_lock: "Fixieren",
      scan_photo: "Foto scannen",
      scan_nfc: "📡 NFC-Plakette tippen",
      qr_spot: "Punkt-QR",
      qr_route: "Routen-QR",
      qr_sub: "Mit jeder Kamera scanbar — 100% offline erzeugt",
      qr_copy_link: "Link kopieren",
      qr_share_card: "PNG-Karte teilen / speichern",
      qr_dl_png: "PNG laden",
      qr_dl_svg: "SVG laden",
      qr_copy_img: "QR-Bild kopieren",
      qr_print: "Plakette drucken",
      qr_done: "Fertig",
      cmp_title: "Offline-Kompass",
      cmp_waiting: "Warte auf GPS...",
      cmp_hint: "Nur für Außen-GPS — in Tiefgaragen & Gebäuden QR scannen.",
      cmp_open_maps: "Route in Maps öffnen ↗",
      cmp_close: "Schließen",
      hist_title: "Verlauf & Routen-Stapel",
      hist_sub: "Tippe auf Hierhin oder stapel mehrere Stopps zu einer Route.",
      hist_active: "Aktive Route",
      hist_save: "+ Speichern",
      hist_clear: "Leeren",
      trust_verified: "✓ Verifizierte Gebäude-Plakette ({venue}) — offline signiert.",
      trust_tampered: "⚠ WARNUNG: Manipulierte QR-Signatur! Diesem Aufkleber nicht vertrauen.",
      trust_jump: "⚠ Positionssprung erkannt ({dist}) — bitte Wandschild prüfen.",
      gm_header: "📍 Genaue Anreisebeschreibung ({name})",
      gm_step: "Schritt {n}",
      gm_floor: "Etage {floor}",
      gm_note: "Hinweis: {note}",
      gm_cta: "1-Tap-Karte & Offline-Indoor-Kompass öffnen:",
      gm_footer: "Funktioniert offline in Tiefgaragen & Treppenhäusern — ohne App-Installation."
    },
    pt: {
      nav_arrival: "Link de Chegada",
      nav_studio: "Estúdio",
      nav_about: "Sobre ↗",
      search_ph: "Buscar rua, local, cidade, código ou GPS...",
      btn_go: "Ir",
      mode_radar: "Radar Offline",
      mode_street: "Mapa",
      mode_sat: "Satélite",
      shared_pin: "Pin compartilhado",
      ready_nav: "Pronto para navegar",
      edit_my_pin: "Editar / Meu Pin",
      seg_global: "Global (15)",
      seg_local: "Local (10)",
      floor_ph: "Andar",
      floor_2d: "Sem andar",
      floor_u0: "U0 (Térreo)",
      floor_u05: "U0.5 (Mezanino)",
      floor_u1: "U1 (Subir 1 andar)",
      floor_u2: "U2 (Subir 2 andares)",
      floor_u3: "U3 (Subir 3 andares)",
      floor_u4: "U4 (Subir 4 andares)",
      floor_d05: "D0.5 (Subsolo)",
      floor_d1: "D1 (Descer 1 andar)",
      floor_d2: "D2 (Descer 2 andares)",
      floor_d25: "D2.5 (Descer 2,5 andares)",
      floor_d3: "D3 (Descer 3 andares)",
      spot_ph: "Texto opcional",
      in_city: "em {city}",
      sq_3m: "quadrado de 3,33 m",
      unverified_note: "Nota não verificada:",
      delivery_note: "Nota de entrega",
      area_dir_empty: "🏛 Diretório do local — Ver ou enviar QR",
      area_dir_open: "Abrir",
      area_dir_add: "+ Adicionar",
      act_copy: "Copiar",
      act_scan: "Escanear QR",
      act_history: "Histórico",
      act_qr: "Meu QR",
      act_share: "Compartilhar",
      install_offline: "Instalar App Offline",
      going_to: "Indo para: {target}",
      tb_switch: "Trocar",
      tb_gps: "GPS",
      tb_scan: "Escanear",
      tb_guide: "Guia",
      tb_next_hint: "Passo 2: Toque em Escanear (interno) ou GPS (externo)",
      tb_walk_preview: "Prévia a pé (Passo 1 → Final): ",
      tb_next_stop: "Próximo ({stop}): ",
      tb_at_step: "📍 No Passo {n} ⇄",
      tb_to_step1: "🚗 Indo para o Passo 1 ⇄",
      tb_drive_step1: "Dirigir até o Passo 1 ↗",
      tb_indoor_locked: "🔒 QR interno fixado",
      tb_outdoor_live: "📡 GPS externo ativo",
      wf_title: "Guia 3D",
      wf_here: "Você está aqui",
      wf_to: "Destino",
      wf_arrived: "✓ VOCÊ CHEGOU!",
      wf_look_sign: "Procure a placa",
      wf_stepfree: "♿ Sem escadas / Acessível",
      wf_scan_next: "Escanear próximo QR",
      wf_view_route: "Ver rota",
      wf_end_trip: "Encerrar",
      wf_open_maps: "Abrir no Apple / Google Maps ↗",
      wf_voice: "🔊 Ouvir",
      wf_voice_stop: "🔇 Parar",
      wf_orbit_hint: "Arraste para girar 3D",
      wf_steps_hdr: "Caminhada em {steps} etapas:",
      wf_step_go: "Vá para {dest}:",
      scan_title: "Escanear QR IndoorStep",
      scan_nav: "Navegar",
      scan_stack: "Empilhar paradas",
      scan_sub: "Aponte para qualquer placa de pilar, elevador ou porta para fixar sua posição offline.",
      scan_lock: "Fixar",
      scan_photo: "Escanear foto",
      scan_nfc: "📡 Aproximar NFC",
      qr_spot: "QR deste ponto",
      qr_route: "QR de rota",
      qr_sub: "Escaneie com qualquer câmera — gerado 100% offline",
      qr_copy_link: "Copiar link",
      qr_share_card: "Compartilhar / Salvar PNG",
      qr_dl_png: "Baixar PNG",
      qr_dl_svg: "Baixar SVG",
      qr_copy_img: "Copiar imagem QR",
      qr_print: "Imprimir placa",
      qr_done: "Concluir",
      cmp_title: "Bússola Offline",
      cmp_waiting: "Aguardando GPS...",
      cmp_hint: "Apenas GPS externo — em garagens ou prédios, use Escanear QR.",
      cmp_open_maps: "Abrir direções no Maps ↗",
      cmp_close: "Fechar",
      hist_title: "Histórico e Rota",
      hist_sub: "Toque em Ir Aqui ou empilhe várias paradas em uma rota completa.",
      hist_active: "Rota ativa",
      hist_save: "+ Salvar",
      hist_clear: "Limpar",
      trust_verified: "✓ Placa oficial verificada ({venue}) — assinada offline.",
      trust_tampered: "⚠ ALERTA: Assinatura QR adulterada! Não confie neste adesivo.",
      trust_jump: "⚠ Salto de localização detectado ({dist}) — confira a placa na parede.",
      gm_header: "📍 Instruções exatas de chegada ({name})",
      gm_step: "Passo {n}",
      gm_floor: "Andar {floor}",
      gm_note: "Observação: {note}",
      gm_cta: "Abra o mapa em 1 toque e a bússola interna offline:",
      gm_footer: "Funciona sem internet em garagens e escadas — sem precisar instalar app."
    },
    it: {
      nav_arrival: "Link d'Arrivo",
      nav_studio: "Studio",
      nav_about: "Info ↗",
      search_ph: "Cerca via, luogo, città, codice o GPS...",
      btn_go: "Vai",
      mode_radar: "Radar Offline",
      mode_street: "Mappa",
      mode_sat: "Satellite",
      shared_pin: "Pin condiviso",
      ready_nav: "Pronto alla guida",
      edit_my_pin: "Modifica / Mio Pin",
      seg_global: "Globale (15)",
      seg_local: "Locale (10)",
      floor_ph: "Piano",
      floor_2d: "Senza piano",
      floor_u0: "U0 (Piano terra)",
      floor_u05: "U0.5 (Ammezzato)",
      floor_u1: "U1 (Sali 1 piano)",
      floor_u2: "U2 (Sali 2 piani)",
      floor_u3: "U3 (Sali 3 piani)",
      floor_u4: "U4 (Sali 4 piani)",
      floor_d05: "D0.5 (Seminterrato)",
      floor_d1: "D1 (Scendi 1 piano)",
      floor_d2: "D2 (Scendi 2 piani)",
      floor_d25: "D2.5 (Scendi 2,5 piani)",
      floor_d3: "D3 (Scendi 3 piani)",
      spot_ph: "Testo opzionale",
      in_city: "a {city}",
      sq_3m: "quadrato di 3,33 m",
      unverified_note: "Nota non verificata:",
      delivery_note: "Nota corriere",
      area_dir_empty: "🏛 Elenco edificio — Sfoglia o invia QR",
      area_dir_open: "Apri",
      area_dir_add: "+ Aggiungi",
      act_copy: "Copia",
      act_scan: "Scansiona QR",
      act_history: "Cronologia",
      act_qr: "Mio QR",
      act_share: "Condividi",
      install_offline: "Installa App Offline",
      going_to: "Destinazione: {target}",
      tb_switch: "Cambia",
      tb_gps: "GPS",
      tb_scan: "Scansiona",
      tb_guide: "Guida",
      tb_next_hint: "Passo 2: Tocca Scansiona (interno) o GPS (esterno)",
      tb_walk_preview: "Anteprima a piedi (Passo 1 → Finale): ",
      tb_next_stop: "Prossimo ({stop}): ",
      tb_at_step: "📍 Al passo {n} ⇄",
      tb_to_step1: "🚗 Verso il passo 1 ⇄",
      tb_drive_step1: "Guida al passo 1 ↗",
      tb_indoor_locked: "🔒 QR interno bloccato",
      tb_outdoor_live: "📡 GPS esterno attivo",
      wf_title: "Guida 3D",
      wf_here: "Sei qui",
      wf_to: "Destinazione",
      wf_arrived: "✓ SEI ARRIVATO!",
      wf_look_sign: "Cerca questo cartello",
      wf_stepfree: "♿ Senza barriere",
      wf_scan_next: "Scansiona prossimo QR",
      wf_view_route: "Vedi percorso",
      wf_end_trip: "Fine",
      wf_open_maps: "Apri in Apple / Google Maps ↗",
      wf_voice: "🔊 Voce",
      wf_voice_stop: "🔇 Stop",
      wf_orbit_hint: "Trascina per ruotare 3D",
      wf_steps_hdr: "Percorso a piedi in {steps} tappe:",
      wf_step_go: "Vai a {dest}:",
      scan_title: "Scansiona QR IndoorStep",
      scan_nav: "Naviga",
      scan_stack: "Impila tappe",
      scan_sub: "Inquadra una targa su pilastro, ascensore o porta per fissare la posizione offline.",
      scan_lock: "Fissa",
      scan_photo: "Scansiona foto",
      scan_nfc: "📡 Tocca NFC",
      qr_spot: "QR di questo punto",
      qr_route: "QR percorso",
      qr_sub: "Scansionabile da qualsiasi telefono — generato 100% offline",
      qr_copy_link: "Copia link",
      qr_share_card: "Condividi / Salva PNG",
      qr_dl_png: "Scarica PNG",
      qr_dl_svg: "Scarica SVG",
      qr_copy_img: "Copia immagine QR",
      qr_print: "Stampa targa",
      qr_done: "Fatto",
      cmp_title: "Bussola Offline",
      cmp_waiting: "In attesa del GPS...",
      cmp_hint: "Solo GPS esterno — al chiuso o in garage usa Scansiona QR.",
      cmp_open_maps: "Apri indicazioni in Maps ↗",
      cmp_close: "Chiudi",
      hist_title: "Cronologia e Percorso",
      hist_sub: "Tocca Vai Qui o impila più tappe in un percorso completo.",
      hist_active: "Percorso attivo",
      hist_save: "+ Salva",
      hist_clear: "Pulisci",
      trust_verified: "✓ Targa ufficiale verificata ({venue}) — firmata offline.",
      trust_tampered: "⚠ ATTENZIONE: Firma QR manomessa! Non fidarti di questo adesivo.",
      trust_jump: "⚠ Salto di posizione rilevato ({dist}) — controlla la targa fisica.",
      gm_header: "📍 Indicazioni esatte di arrivo ({name})",
      gm_step: "Tappa {n}",
      gm_floor: "Piano {floor}",
      gm_note: "Nota: {note}",
      gm_cta: "Apri mappa 1-tap e bussola interna offline:",
      gm_footer: "Funziona offline in garage e scale — nessuna app da installare."
    },
    ja: {
      nav_arrival: "案内リンク作成",
      nav_studio: "スタジオ",
      nav_about: "概要 ↗",
      search_ph: "住所・施設名・都市・IndoorStep・GPSを検索...",
      btn_go: "移動",
      mode_radar: "オフラインレーダー",
      mode_street: "地図",
      mode_sat: "衛星写真",
      shared_pin: "共有ピン",
      ready_nav: "案内準備完了",
      edit_my_pin: "編集 / 自分のピン",
      seg_global: "グローバル (15)",
      seg_local: "市内短縮 (10)",
      floor_ph: "階",
      floor_2d: "階指定なし",
      floor_u0: "U0 (1階 / 地上)",
      floor_u05: "U0.5 (中2階)",
      floor_u1: "U1 (1階上へ)",
      floor_u2: "U2 (2階上へ)",
      floor_u3: "U3 (3階上へ)",
      floor_u4: "U4 (4階上へ)",
      floor_d05: "D0.5 (半地下)",
      floor_d1: "D1 (地下1階 / 1階下)",
      floor_d2: "D2 (地下2階 / 2階下)",
      floor_d25: "D2.5 (2.5階下)",
      floor_d3: "D3 (地下3階 / 3階下)",
      spot_ph: "目印（任意）",
      in_city: "{city} 内",
      sq_3m: "3.33m 四方",
      unverified_note: "未確認メモ:",
      delivery_note: "配達メモ",
      area_dir_empty: "🏛 建物・エリアQR一覧 — 閲覧または登録",
      area_dir_open: "開く",
      area_dir_add: "+ 追加",
      act_copy: "コピー",
      act_scan: "QR読取",
      act_history: "履歴",
      act_qr: "QR表示",
      act_share: "共有",
      install_offline: "オフラインアプリとして追加",
      going_to: "目的地: {target}",
      tb_switch: "切替",
      tb_gps: "GPS",
      tb_scan: "読取",
      tb_guide: "案内",
      tb_next_hint: "次へ: 屋内は「読取」、屋外は「GPS」をタップ",
      tb_walk_preview: "徒歩プレビュー (地点1 → 目的地): ",
      tb_next_stop: "次の地点 ({stop}): ",
      tb_at_step: "📍 地点{n}にいます ⇄",
      tb_to_step1: "🚗 地点1へ向かう ⇄",
      tb_drive_step1: "地点1へ車ルート ↗",
      tb_indoor_locked: "🔒 屋内QRで測位済み",
      tb_outdoor_live: "📡 屋外GPS測位中",
      wf_title: "3Dガイド",
      wf_here: "現在地",
      wf_to: "目的地",
      wf_arrived: "✓ 目的地に到着しました！",
      wf_look_sign: "目印の表示",
      wf_stepfree: "♿ バリアフリー優先",
      wf_scan_next: "次のQRをスキャン",
      wf_view_route: "地図で見る",
      wf_end_trip: "案内終了",
      wf_open_maps: "Apple / Googleマップで開く ↗",
      wf_voice: "🔊 音声",
      wf_voice_stop: "🔇 停止",
      wf_orbit_hint: "ドラッグで3D回転",
      wf_steps_hdr: "全{steps}区間の徒歩ルート:",
      wf_step_go: "{dest}へ:",
      scan_title: "近くのIndoorStep QRをスキャン",
      scan_nav: "ナビ開始",
      scan_stack: "経由地を追加",
      scan_sub: "柱・エレベーター・入口のプレートを読み取ると、オフラインで現在地を正確に特定します。",
      scan_lock: "確定",
      scan_photo: "写真から読取",
      scan_nfc: "📡 NFCタグ読取",
      qr_spot: "この場所のQR",
      qr_route: "ルートQR",
      qr_sub: "標準カメラで読取可能 — 100%オフライン生成",
      qr_copy_link: "リンクをコピー",
      qr_share_card: "印刷用PNGカードを共有/保存",
      qr_dl_png: "PNG保存",
      qr_dl_svg: "SVG保存",
      qr_copy_img: "QR画像をコピー",
      qr_print: "プレート印刷",
      qr_done: "閉じる",
      cmp_title: "オフラインコンパス",
      cmp_waiting: "GPS測位中...",
      cmp_hint: "屋外GPS専用 — 屋内や地下駐車場では「QR読取」をお使いください。",
      cmp_open_maps: "マップで屋外ルートを開く ↗",
      cmp_close: "閉じる",
      hist_title: "履歴とルート作成",
      hist_sub: "「ここへ行く」で即案内、または複数地点を追加してルートを作成できます。",
      hist_active: "現在のルート",
      hist_save: "+ 保存",
      hist_clear: "クリア",
      trust_verified: "✓ 公式署名済みプレート（{venue}）— オフライン検証済み。",
      trust_tampered: "⚠ 警告: 改ざんまたは偽造QRの可能性があります！信用しないでください。",
      trust_jump: "⚠ 位置の大幅なズレを検出（{dist}）— 壁の表記を確認してください。",
      gm_header: "📍 到着ガイド（{name}）",
      gm_step: "ステップ {n}",
      gm_floor: "{floor}階",
      gm_note: "メモ: {note}",
      gm_cta: "1タップ地図＆屋内オフラインコンパスを開く（自動で日本語表示）:",
      gm_footer: "地下駐車場や電波の届かない建物内でも動作・アプリ不要。"
    },
    ko: {
      nav_arrival: "도착 안내 링크",
      nav_studio: "스튜디오",
      nav_about: "소개 ↗",
      search_ph: "주소, 장소, 도시, IndoorStep 또는 GPS 검색...",
      btn_go: "이동",
      mode_radar: "오프라인 레이더",
      mode_street: "지도",
      mode_sat: "위성",
      shared_pin: "공유 핀",
      ready_nav: "안내 준비 완료",
      edit_my_pin: "편집 / 내 핀",
      seg_global: "글로벌 (15)",
      seg_local: "로컬 (10)",
      floor_ph: "층",
      floor_2d: "층 없음",
      floor_u0: "U0 (1층 / 지상)",
      floor_u05: "U0.5 (중층)",
      floor_u1: "U1 (1층 위로)",
      floor_u2: "U2 (2층 위로)",
      floor_u3: "U3 (3층 위로)",
      floor_u4: "U4 (4층 위로)",
      floor_d05: "D0.5 (반지하)",
      floor_d1: "D1 (지하 1층)",
      floor_d2: "D2 (지하 2층)",
      floor_d25: "D2.5 (2.5층 아래)",
      floor_d3: "D3 (지하 3층)",
      spot_ph: "표지판 (선택)",
      in_city: "{city} 내",
      sq_3m: "3.33m 구역",
      unverified_note: "미확인 메모:",
      delivery_note: "배달 메모",
      area_dir_empty: "🏛 건물 · 구역 QR 안내 — 보기 또는 등록",
      area_dir_open: "열기",
      area_dir_add: "+ 추가",
      act_copy: "복사",
      act_scan: "QR 스캔",
      act_history: "기록",
      act_qr: "내 QR",
      act_share: "공유",
      install_offline: "오프라인 앱 설치",
      going_to: "목적지: {target}",
      tb_switch: "변경",
      tb_gps: "GPS",
      tb_scan: "스캔",
      tb_guide: "안내",
      tb_next_hint: "실내는 스캔, 실외는 GPS를 눌러 안내를 시작하세요",
      tb_walk_preview: "도보 미리보기 (1단계 → 목적지): ",
      tb_next_stop: "다음 ({stop}): ",
      tb_at_step: "📍 {n}단계 위치 ⇄",
      tb_to_step1: "🚗 1단계로 이동 ⇄",
      tb_drive_step1: "1단계 길찾기 ↗",
      tb_indoor_locked: "🔒 실내 QR 위치 고정",
      tb_outdoor_live: "📡 실외 GPS 활성",
      wf_title: "3D 안내",
      wf_here: "현재 위치",
      wf_to: "목적지",
      wf_arrived: "✓ 도착했습니다!",
      wf_look_sign: "표지판 확인",
      wf_stepfree: "♿ 계단 없는 경로",
      wf_scan_next: "다음 QR 스캔",
      wf_view_route: "경로 보기",
      wf_end_trip: "안내 종료",
      wf_open_maps: "Apple / Google 지도에서 열기 ↗",
      wf_voice: "🔊 음성",
      wf_voice_stop: "🔇 중지",
      wf_orbit_hint: "드래그하여 3D 회전",
      wf_steps_hdr: "총 {steps}단계 도보 경로:",
      wf_step_go: "{dest} 방면:",
      scan_title: "주변 IndoorStep QR 스캔",
      scan_nav: "길안내",
      scan_stack: "경유지 추가",
      scan_sub: "기둥, 엘리베이터 또는 출입구 QR을 스캔하면 오프라인으로 정확한 위치가 고정됩니다.",
      scan_lock: "고정",
      scan_photo: "사진 스캔",
      scan_nfc: "📡 NFC 태그",
      qr_spot: "현재 위치 QR",
      qr_route: "경로 QR",
      qr_sub: "모든 휴대폰 카메라로 스캔 — 100% 오프라인 생성",
      qr_copy_link: "링크 복사",
      qr_share_card: "인쇄용 PNG 카드 공유/저장",
      qr_dl_png: "PNG 저장",
      qr_dl_svg: "SVG 저장",
      qr_copy_img: "QR 이미지 복사",
      qr_print: "안내판 인쇄",
      qr_done: "완료",
      cmp_title: "오프라인 나침반",
      cmp_waiting: "GPS 수신 중...",
      cmp_hint: "실외 GPS 전용 — 실내나 지하주차장에서는 QR 스캔을 사용하세요.",
      cmp_open_maps: "지도에서 길찾기 열기 ↗",
      cmp_close: "닫기",
      hist_title: "기록 및 경로 스택",
      hist_sub: "여기로 가기를 누르거나 여러 지점을 쌓아 경로를 만드세요.",
      hist_active: "활성 경로",
      hist_save: "+ 저장",
      hist_clear: "지우기",
      trust_verified: "✓ 공식 인증 시설 QR ({venue}) — 오프라인 서명 확인됨.",
      trust_tampered: "⚠ 경고: 위조 또는 변조된 QR 서명입니다! 신뢰하지 마세요.",
      trust_jump: "⚠ 위치 급변 감지 ({dist}) — 벽면 표지판을 확인하세요.",
      gm_header: "📍 정확한 도착 안내 ({name})",
      gm_step: "{n}단계",
      gm_floor: "{floor}층",
      gm_note: "메모: {note}",
      gm_cta: "원탭 지도 및 오프라인 실내 나침반 열기:",
      gm_footer: "지하주차장·계단에서도 인터넷 없이 작동하며 앱 설치가 필요 없습니다."
    },
    zh: {
      nav_arrival: "到达指引",
      nav_studio: "工作室",
      nav_about: "关于 ↗",
      search_ph: "搜索街道、地标、城市、IndoorStep 或 GPS...",
      btn_go: "前往",
      mode_radar: "离线雷达",
      mode_street: "地图",
      mode_sat: "卫星图",
      shared_pin: "分享定位",
      ready_nav: "准备导航",
      edit_my_pin: "编辑 / 我的位置",
      seg_global: "全球 (15位)",
      seg_local: "同城 (10位)",
      floor_ph: "楼层",
      floor_2d: "无楼层",
      floor_u0: "U0（1层 / 地面）",
      floor_u05: "U0.5（夹层）",
      floor_u1: "U1（上1层）",
      floor_u2: "U2（上2层）",
      floor_u3: "U3（上3层）",
      floor_u4: "U4（上4层）",
      floor_d05: "D0.5（半地下）",
      floor_d1: "D1（地下1层）",
      floor_d2: "D2（地下2层）",
      floor_d25: "D2.5（下2.5层）",
      floor_d3: "D3（地下3层）",
      spot_ph: "门牌/车位（可选）",
      in_city: "位于 {city}",
      sq_3m: "3.33米方格",
      unverified_note: "未验证备注：",
      delivery_note: "配送备注",
      area_dir_empty: "🏛 建筑与区域二维码目录 — 浏览或提交",
      area_dir_open: "打开",
      area_dir_add: "+ 添加",
      act_copy: "复制",
      act_scan: "扫码",
      act_history: "历史",
      act_qr: "二维码",
      act_share: "分享",
      install_offline: "安装离线应用",
      going_to: "前往：{target}",
      tb_switch: "切换",
      tb_gps: "GPS",
      tb_scan: "扫码",
      tb_guide: "导航",
      tb_next_hint: "室内请点“扫码”，室外请点“GPS”开始指引",
      tb_walk_preview: "步行预览（第1站 → 终点）：",
      tb_next_stop: "下一站（{stop}）：",
      tb_at_step: "📍 已在第 {n} 站 ⇄",
      tb_to_step1: "🚗 前往第 1 站 ⇄",
      tb_drive_step1: "驾车前往第 1 站 ↗",
      tb_indoor_locked: "🔒 室内二维码已定位",
      tb_outdoor_live: "📡 室外实时 GPS",
      wf_title: "3D 指引",
      wf_here: "当前位置",
      wf_to: "目的地",
      wf_arrived: "✓ 已到达目的地！",
      wf_look_sign: "寻找现场标识",
      wf_stepfree: "♿ 无障碍 / 婴儿车模式",
      wf_scan_next: "扫描下一个二维码",
      wf_view_route: "查看路线",
      wf_end_trip: "结束导航",
      wf_open_maps: "在 Apple / Google 地图中打开 ↗",
      wf_voice: "🔊 语音",
      wf_voice_stop: "🔇 停止",
      wf_orbit_hint: "拖动旋转 3D 视角",
      wf_steps_hdr: "共 {steps} 步步行路线：",
      wf_step_go: "前往 {dest}：",
      scan_title: "扫描附近 IndoorStep 二维码",
      scan_nav: "导航",
      scan_stack: "连续扫码组路线",
      scan_sub: "对准立柱、电梯口或门牌二维码即可 100% 离线精准定位。",
      scan_lock: "锁定",
      scan_photo: "识别照片",
      scan_nfc: "📡 轻触 NFC 铭牌",
      qr_spot: "当前地点二维码",
      qr_route: "路线二维码",
      qr_sub: "任意手机相机扫码 — 100% 本地离线生成",
      qr_copy_link: "复制链接",
      qr_share_card: "分享 / 保存可打印 PNG 卡片",
      qr_dl_png: "下载 PNG",
      qr_dl_svg: "下载 SVG",
      qr_copy_img: "复制二维码图片",
      qr_print: "打印门牌",
      qr_done: "完成",
      cmp_title: "离线指南针",
      cmp_waiting: "正在获取 GPS...",
      cmp_hint: "仅限室外 GPS — 室内或地下车库请使用“扫码”。",
      cmp_open_maps: "在地图中打开室外路线 ↗",
      cmp_close: "关闭",
      hist_title: "历史记录与路线",
      hist_sub: "点击“去这里”立即导航，或叠加多个地点生成多段路线。",
      hist_active: "当前路线",
      hist_save: "+ 保存",
      hist_clear: "清除",
      trust_verified: "✓ 官方签名认证铭牌（{venue}）— 已离线验签。",
      trust_tampered: "⚠ 警告：二维码签名被篡改或伪造！请勿轻信此贴纸。",
      trust_jump: "⚠ 检测到位置异常跳变（{dist}）— 请核对墙面文字。",
      gm_header: "📍 精准到达路线（{name}）",
      gm_step: "第 {n} 步",
      gm_floor: "{floor} 层",
      gm_note: "备注：{note}",
      gm_cta: "点击打开一键地图与室内离线指南针：",
      gm_footer: "地下车库与无信号楼道也能使用，无需安装任何 App。"
    },
    "zh-TW": {
      nav_arrival: "抵達指引",
      nav_studio: "工作室",
      nav_about: "關於 ↗",
      search_ph: "搜尋街道、地標、城市、IndoorStep 或 GPS...",
      btn_go: "前往",
      mode_radar: "離線雷達",
      mode_street: "地圖",
      mode_sat: "衛星圖",
      shared_pin: "分享定位",
      ready_nav: "準備導航",
      edit_my_pin: "編輯 / 我的位置",
      seg_global: "全球 (15碼)",
      seg_local: "同城 (10碼)",
      floor_ph: "樓層",
      floor_2d: "無樓層",
      floor_u0: "U0（1樓 / 地面）",
      floor_u05: "U0.5（夾層）",
      floor_u1: "U1（上1樓）",
      floor_u2: "U2（上2樓）",
      floor_u3: "U3（上3樓）",
      floor_u4: "U4（上4樓）",
      floor_d05: "D0.5（半地下）",
      floor_d1: "D1（地下1樓）",
      floor_d2: "D2（地下2樓）",
      floor_d25: "D2.5（下2.5樓）",
      floor_d3: "D3（地下3樓）",
      spot_ph: "門牌/車位（選填）",
      in_city: "位於 {city}",
      sq_3m: "3.33公尺方格",
      unverified_note: "未驗證備註：",
      delivery_note: "配送備註",
      area_dir_empty: "🏛 建築與區域 QR 目錄 — 瀏覽或提交",
      area_dir_open: "開啟",
      area_dir_add: "+ 新增",
      act_copy: "複製",
      act_scan: "掃描 QR",
      act_history: "紀錄",
      act_qr: "我的 QR",
      act_share: "分享",
      install_offline: "安裝離線 App",
      going_to: "前往：{target}",
      tb_switch: "切換",
      tb_gps: "GPS",
      tb_scan: "掃描",
      tb_guide: "導航",
      tb_next_hint: "室內請點「掃描」，室外請點「GPS」開始指引",
      tb_walk_preview: "步行預覽（第1站 → 終點）：",
      tb_next_stop: "下一站（{stop}）：",
      tb_at_step: "📍 已在第 {n} 站 ⇄",
      tb_to_step1: "🚗 前往第 1 站 ⇄",
      tb_drive_step1: "開車前往第 1 站 ↗",
      tb_indoor_locked: "🔒 室內 QR 已定位",
      tb_outdoor_live: "📡 室外即時 GPS",
      wf_title: "3D 指引",
      wf_here: "目前位置",
      wf_to: "目的地",
      wf_arrived: "✓ 已抵達目的地！",
      wf_look_sign: "尋找現場標示",
      wf_stepfree: "♿ 無障礙模式",
      wf_scan_next: "掃描下一個 QR",
      wf_view_route: "檢視路線",
      wf_end_trip: "結束導航",
      wf_open_maps: "在 Apple / Google 地圖開啟 ↗",
      wf_voice: "🔊 語音",
      wf_voice_stop: "🔇 停止",
      wf_orbit_hint: "拖曳旋轉 3D 視角",
      wf_steps_hdr: "共 {steps} 步步行路線：",
      wf_step_go: "前往 {dest}：",
      scan_title: "掃描附近 IndoorStep QR",
      scan_nav: "導航",
      scan_stack: "連續掃描組路線",
      scan_sub: "對準柱子、電梯口或門牌 QR 即可 100% 離線精準定位。",
      scan_lock: "鎖定",
      scan_photo: "掃描照片",
      scan_nfc: "📡 感應 NFC 銘牌",
      qr_spot: "此處 QR",
      qr_route: "路線 QR",
      qr_sub: "任意手機相機掃描 — 100% 離線產生",
      qr_copy_link: "複製連結",
      qr_share_card: "分享 / 儲存可列印 PNG 卡片",
      qr_dl_png: "下載 PNG",
      qr_dl_svg: "下載 SVG",
      qr_copy_img: "複製 QR 圖片",
      qr_print: "列印門牌",
      qr_done: "完成",
      cmp_title: "離線指南針",
      cmp_waiting: "正在取得 GPS...",
      cmp_hint: "僅限戶外 GPS — 室內或地下停車場請使用「掃描 QR」。",
      cmp_open_maps: "在地圖開啟戶外路線 ↗",
      cmp_close: "關閉",
      hist_title: "紀錄與路線",
      hist_sub: "點擊「前往此處」立即導航，或疊加多個地點建立路線。",
      hist_active: "目前路線",
      hist_save: "+ 儲存",
      hist_clear: "清除",
      trust_verified: "✓ 官方簽章認證銘牌（{venue}）— 已離線驗證。",
      trust_tampered: "⚠ 警告：QR 簽章遭竄改或偽造！請勿輕信此貼紙。",
      trust_jump: "⚠ 偵測到位置異常跳躍（{dist}）— 請核對牆面文字。",
      gm_header: "📍 精準抵達路線（{name}）",
      gm_step: "第 {n} 步",
      gm_floor: "{floor} 樓",
      gm_note: "備註：{note}",
      gm_cta: "點擊開啟一鍵地圖與室內離線指南針：",
      gm_footer: "地下停車場與無訊號梯間皆可使用，免安裝 App。"
    },
    ar: {
      nav_arrival: "رابط الوصول",
      nav_studio: "الاستوديو",
      nav_about: "حول ↗",
      search_ph: "ابحث عن شارع أو معلم أو مدينة أو رمز أو GPS...",
      btn_go: "انتقل",
      mode_radar: "رادار بدون إنترنت",
      mode_street: "خريطة",
      mode_sat: "قمر صناعي",
      shared_pin: "موقع مشترك",
      ready_nav: "جاهز للتوجيه",
      edit_my_pin: "تعديل / موقعي",
      seg_global: "عالمي (15)",
      seg_local: "محلي (10)",
      floor_ph: "الطابق",
      floor_2d: "بدون طابق",
      floor_u0: "U0 (الطابق الأرضي)",
      floor_u05: "U0.5 (الميزانين)",
      floor_u1: "U1 (أعلى طابق 1)",
      floor_u2: "U2 (أعلى طابقين)",
      floor_u3: "U3 (أعلى 3 طوابق)",
      floor_u4: "U4 (أعلى 4 طوابق)",
      floor_d05: "D0.5 (أرضي سفلي)",
      floor_d1: "D1 (سرداب 1)",
      floor_d2: "D2 (سرداب 2)",
      floor_d25: "D2.5 (أسفل 2.5)",
      floor_d3: "D3 (سرداب 3)",
      spot_ph: "نص اختياري",
      in_city: "في {city}",
      sq_3m: "مربع 3.33 م",
      unverified_note: "ملاحظة غير موثقة:",
      delivery_note: "ملاحظة التوصيل",
      area_dir_empty: "🏛 دليل المبنى والمنطقة — تصفح أو أضف رمز QR",
      area_dir_open: "فتح",
      area_dir_add: "+ إضافة",
      act_copy: "نسخ",
      act_scan: "مسح QR",
      act_history: "السجل",
      act_qr: "رمز QR",
      act_share: "مشاركة",
      install_offline: "تثبيت التطبيق دون إنترنت",
      going_to: "الوجهة: {target}",
      tb_switch: "تبديل",
      tb_gps: "GPS",
      tb_scan: "مسح",
      tb_guide: "الدليل",
      tb_next_hint: "اضغط مسح (بالداخل) أو GPS (بالخارج) لبدء التوجيه",
      tb_walk_preview: "معاينة المشي (الخطوة 1 ← الوجهة): ",
      tb_next_stop: "التالي ({stop}): ",
      tb_at_step: "📍 عند الخطوة {n} ⇄",
      tb_to_step1: "🚗 متجه للخطوة 1 ⇄",
      tb_drive_step1: "القيادة للخطوة 1 ↗",
      tb_indoor_locked: "🔒 تم تحديد الموقع الداخلي بـ QR",
      tb_outdoor_live: "📡 GPS خارجي نشط",
      wf_title: "دليل 3D",
      wf_here: "موقعك الحالي",
      wf_to: "الوجهة",
      wf_arrived: "✓ لقد وصلت!",
      wf_look_sign: "ابحث عن اللوحة",
      wf_stepfree: "♿ مسار بدون سلالم",
      wf_scan_next: "مسح رمز QR التالي",
      wf_view_route: "عرض المسار",
      wf_end_trip: "إنهاء",
      wf_open_maps: "فتح الوجهة في خرائط Apple / Google ↗",
      wf_voice: "🔊 صوت",
      wf_voice_stop: "🔇 إيقاف",
      wf_orbit_hint: "اسحب لتدوير \u20663D\u2069",
      wf_steps_hdr: "مسار مشي من {steps} خطوات:",
      wf_step_go: "توجه إلى {dest}:",
      scan_title: "مسح رمز IndoorStep القريب",
      scan_nav: "توجيه",
      scan_stack: "تجميع المحطات",
      scan_sub: "وجّه الكاميرا نحو أي لوحة على عمود أو مصعد أو باب لتحديد موقعك بدقة بدون إنترنت.",
      scan_lock: "تثبيت",
      scan_photo: "مسح صورة",
      scan_nfc: "📡 لمس بطاقة NFC",
      qr_spot: "رمز هذه النقطة",
      qr_route: "رمز المسار",
      qr_sub: "امسح بأي كاميرا هاتف — مُنشأ 100% بدون إنترنت",
      qr_copy_link: "نسخ الرابط",
      qr_share_card: "مشاركة / حفظ بطاقة PNG",
      qr_dl_png: "تنزيل PNG",
      qr_dl_svg: "تنزيل SVG",
      qr_copy_img: "نسخ صورة QR",
      qr_print: "طباعة اللوحة",
      qr_done: "تم",
      cmp_title: "بوصلة بدون إنترنت",
      cmp_waiting: "بانتظار إشارة GPS...",
      cmp_hint: "للمناطق المفتوحة فقط — في المباني والمواقف استخدم مسح QR.",
      cmp_open_maps: "فتح الاتجاهات في الخرائط ↗",
      cmp_close: "إغلاق",
      hist_title: "السجل ومسار الرحلة",
      hist_sub: "اضغط للتوجيه الفوري أو اجمع عدة نقاط في مسار واحد.",
      hist_active: "المسار النشط",
      hist_save: "+ حفظ",
      hist_clear: "مسح",
      trust_verified: "✓ لوحة رسمية موثّقة ({venue}) — موقّعة رقمياً دون إنترنت.",
      trust_tampered: "⚠ تحذير: توقيع QR مزوّر أو معدّل! لا تثق بهذا الملصق.",
      trust_jump: "⚠ تم رصد قفزة في الموقع ({dist}) — تحقق من اللوحة المثبتة.",
      gm_header: "📍 تعليمات الوصول الدقيقة ({name})",
      gm_step: "الخطوة {n}",
      gm_floor: "الطابق {floor}",
      gm_note: "ملاحظة: {note}",
      gm_cta: "افتح الخريطة بضغطة واحدة والبوصلة الداخلية دون إنترنت:",
      gm_footer: "يعمل دون شبكة في المواقف والسلالم — لا يحتاج تثبيت تطبيق."
    },
    tr: {
      nav_arrival: "Varış Bağlantısı",
      nav_studio: "Stüdyo",
      nav_about: "Hakkında ↗",
      search_ph: "Sokak, yer, şehir, IndoorStep veya GPS ara...",
      btn_go: "Git",
      mode_radar: "Çevrimdışı Radar",
      mode_street: "Harita",
      mode_sat: "Uydu",
      shared_pin: "Paylaşılan Pin",
      ready_nav: "Yönlendirmeye hazır",
      edit_my_pin: "Düzenle / Pinim",
      seg_global: "Küresel (15)",
      seg_local: "Yerel (10)",
      floor_ph: "Kat",
      floor_2d: "Kat yok",
      floor_u0: "U0 (Zemin Kat)",
      floor_u05: "U0.5 (Asma Kat)",
      floor_u1: "U1 (1 Kat Yukarı)",
      floor_u2: "U2 (2 Kat Yukarı)",
      floor_u3: "U3 (3 Kat Yukarı)",
      floor_u4: "U4 (4 Kat Yukarı)",
      floor_d05: "D0.5 (Alt Zemin)",
      floor_d1: "D1 (1 Kat Aşağı)",
      floor_d2: "D2 (2 Kat Aşağı)",
      floor_d25: "D2.5 (2,5 Kat Aşağı)",
      floor_d3: "D3 (3 Kat Aşağı)",
      spot_ph: "İsteğe bağlı metin",
      in_city: "{city} içinde",
      sq_3m: "3,33 m kare",
      unverified_note: "Doğrulanmamış not:",
      delivery_note: "Teslimat Notu",
      area_dir_empty: "🏛 Bina ve Bölge QR Rehberi — Göz At veya Ekle",
      area_dir_open: "Aç",
      area_dir_add: "+ Ekle",
      act_copy: "Kopyala",
      act_scan: "QR Tara",
      act_history: "Geçmiş",
      act_qr: "QR Kodum",
      act_share: "Paylaş",
      install_offline: "Çevrimdışı Uygulamayı Yükle",
      going_to: "Hedef: {target}",
      tb_switch: "Değiştir",
      tb_gps: "GPS",
      tb_scan: "Tara",
      tb_guide: "Rehber",
      tb_next_hint: "İç mekanda Tara, dış mekanda GPS düğmesine dokunun",
      tb_walk_preview: "Yürüyüş önizlemesi (Adım 1 → Hedef): ",
      tb_next_stop: "Sonraki ({stop}): ",
      tb_at_step: "📍 Adım {n} konumunda ⇄",
      tb_to_step1: "🚗 Adım 1'e gidiliyor ⇄",
      tb_drive_step1: "Adım 1'e sürüş ↗",
      tb_indoor_locked: "🔒 İç Mekan QR Kilitli",
      tb_outdoor_live: "📡 Canlı Dış GPS",
      wf_title: "3D Rehber",
      wf_here: "Buradasınız",
      wf_to: "Hedef",
      wf_arrived: "✓ HEDEFE ULAŞTINIZ!",
      wf_look_sign: "Bu tabelaya bakın",
      wf_stepfree: "♿ Basamaksız / Erişilebilir",
      wf_scan_next: "Sonraki QR'ı Tara",
      wf_view_route: "Rotayı Gör",
      wf_end_trip: "Bitir",
      wf_open_maps: "Apple / Google Haritalar'da Aç ↗",
      wf_voice: "🔊 Sesli",
      wf_voice_stop: "🔇 Dur",
      wf_orbit_hint: "3D döndürmek için sürükleyin",
      wf_steps_hdr: "{steps} adımlı yürüyüş rotası:",
      wf_step_go: "{dest} yönüne git:",
      scan_title: "Yakındaki IndoorStep QR'ı Tara",
      scan_nav: "Yönlendir",
      scan_stack: "Durak Ekle",
      scan_sub: "Çevrimdışı tam konum için kolon, asansör veya kapı levhasını tarayın.",
      scan_lock: "Kilitle",
      scan_photo: "Fotoğraf Tara",
      scan_nfc: "📡 NFC Okut",
      qr_spot: "Bu Noktanın QR'ı",
      qr_route: "Rota QR",
      qr_sub: "Her telefon kamerasıyla taranır — %100 çevrimdışı",
      qr_copy_link: "Bağlantıyı Kopyala",
      qr_share_card: "Yazdırılabilir PNG Kartı Paylaş",
      qr_dl_png: "PNG İndir",
      qr_dl_svg: "SVG İndir",
      qr_copy_img: "QR Görselini Kopyala",
      qr_print: "Levha Yazdır",
      qr_done: "Tamam",
      cmp_title: "Çevrimdışı Pusula",
      cmp_waiting: "GPS bekleniyor...",
      cmp_hint: "Yalnızca açık alan GPS — kapalı alanlarda QR Tara kullanın.",
      cmp_open_maps: "Haritalar'da Yol Tarifi Aç ↗",
      cmp_close: "Kapat",
      hist_title: "Geçmiş ve Rota",
      hist_sub: "Anında yönlendirme için dokunun veya birden fazla durağı birleştirin.",
      hist_active: "Aktif Rota",
      hist_save: "+ Kaydet",
      hist_clear: "Temizle",
      trust_verified: "✓ Doğrulanmış Resmi Levha ({venue}) — çevrimdışı imzalı.",
      trust_tampered: "⚠ UYARI: Sahte veya değiştirilmiş QR imzası! Bu etikete güvenmeyin.",
      trust_jump: "⚠ Konum sıçraması algılandı ({dist}) — duvar tabelasını kontrol edin.",
      gm_header: "📍 Kesin Varış Tarifi ({name})",
      gm_step: "Adım {n}",
      gm_floor: "Kat {floor}",
      gm_note: "Not: {note}",
      gm_cta: "Tek dokunuşla harita ve çevrimdışı iç mekan pusulasını açın:",
      gm_footer: "Otopark ve merdivenlerde internetsiz çalışır — uygulama gerekmez."
    },
    id: {
      nav_arrival: "Panduan Kedatangan",
      nav_studio: "Studio",
      nav_about: "Tentang ↗",
      search_ph: "Cari toko, restoran, toilet, jemputan taksi…",
      btn_go: "Cari",
      mode_radar: "Radar Offline",
      mode_street: "Peta Jalan",
      mode_sat: "Satelit",
      shared_pin: "Pin Dibagikan",
      ready_nav: "Siap bernavigasi",
      edit_my_pin: "Edit / Pin Saya",
      seg_global: "Global (15)",
      seg_local: "Lokal (10)",
      floor_ph: "Lantai",
      floor_2d: "Tanpa lantai",
      floor_u0: "U0 (Lantai Dasar)",
      floor_u05: "U0.5 (Mezanin)",
      floor_u1: "U1 (Lantai 1)",
      floor_u2: "U2 (Lantai 2)",
      floor_u3: "U3 (Lantai 3)",
      floor_u4: "U4 (Lantai 4)",
      floor_d05: "D0.5 (Lower Ground)",
      floor_d1: "D1 (Basemen B1)",
      floor_d2: "D2 (Basemen B2)",
      floor_d25: "D2.5 (Basemen B2.5)",
      floor_d3: "D3 (Basemen B3)",
      spot_ph: "Teks opsional",
      in_city: "di {city}",
      sq_3m: "kotak 3,33 m",
      unverified_note: "Catatan belum terverifikasi:",
      delivery_note: "Catatan Pengiriman",
      area_dir_empty: "🏛 Direktori Gedung & Mal — Telusuri atau Kirim QR",
      area_dir_open: "Buka",
      area_dir_add: "+ Tambah",
      act_copy: "Salin",
      act_scan: "Pindai QR",
      act_history: "Riwayat",
      act_qr: "QR Saya",
      act_share: "Bagikan",
      install_offline: "Pasang Aplikasi Offline",
      going_to: "Menuju: {target}",
      tb_switch: "Ganti",
      tb_gps: "GPS",
      tb_scan: "Pindai",
      tb_guide: "Panduan",
      tb_next_hint: "Langkah 2: Ketuk Pindai (dalam ruangan) atau GPS (luar ruangan) untuk mulai",
      tb_walk_preview: "Pratinjau jalan kaki (Langkah 1 → Tujuan): ",
      tb_next_stop: "Berikutnya ({stop}): ",
      tb_at_step: "📍 Di Langkah {n} ⇄",
      tb_to_step1: "🚗 Menuju Langkah 1 ⇄",
      tb_drive_step1: "Arahkan ke Langkah 1 ↗",
      tb_indoor_locked: "🔒 QR Ruangan Terkunci",
      tb_outdoor_live: "📡 GPS Luar Aktif",
      wf_title: "Panduan 3D",
      wf_here: "Anda di Sini",
      wf_to: "Tujuan",
      wf_arrived: "✓ ANDA SUDAH TIBA!",
      wf_look_sign: "Cari papan petunjuk",
      wf_stepfree: "♿ Bebas Tangga (Lift & ram saja)",
      wf_scan_next: "Pindai QR Berikutnya",
      wf_view_route: "Lihat Rute",
      wf_end_trip: "Selesai",
      wf_open_maps: "Buka Tujuan di Apple / Google Maps ↗",
      wf_voice: "🔊 Suara",
      wf_voice_stop: "🔇 Henti",
      wf_orbit_hint: "Geser untuk putar 3D",
      wf_steps_hdr: "Rute jalan kaki {steps} langkah ({stops} titik):",
      wf_step_go: "Menuju {dest}:",
      scan_title: "Pindai QR IndoorStep",
      scan_nav: "Navigasi",
      scan_stack: "Tumpuk Tujuan",
      scan_sub: "Arahkan kamera ke plakat pilar, lift, atau pintu untuk mengunci posisi persis Anda (error 0 m) secara offline.",
      scan_lock: "Kunci",
      scan_photo: "Pindai Foto",
      scan_nfc: "📡 Tempel NFC",
      qr_spot: "QR Titik Ini",
      qr_route: "QR Rute (Sini → Tujuan)",
      qr_sub: "Pindai dengan kamera ponsel apa saja — dibuat 100% offline",
      qr_copy_link: "Salin Tautan",
      qr_share_card: "Bagikan / Simpan Kartu PNG",
      qr_dl_png: "Unduh PNG",
      qr_dl_svg: "Unduh SVG",
      qr_copy_img: "Salin Gambar QR",
      qr_print: "Cetak Plakat Pintu",
      qr_done: "Selesai",
      cmp_title: "Kompas Offline",
      cmp_waiting: "Menunggu GPS...",
      cmp_hint: "Hanya GPS luar ruangan — di dalam mal atau parkiran basemen gunakan Pindai QR (tanpa GPS).",
      cmp_open_maps: "Buka Rute Luar di Maps ↗",
      cmp_close: "Tutup Kompas",
      hist_title: "Riwayat & Rute",
      hist_sub: "Ketuk Ke Sini untuk rute langsung, atau + Langkah untuk menyusun beberapa tujuan.",
      hist_active: "Rute Aktif",
      hist_save: "+ Simpan",
      hist_clear: "Hapus",
      trust_verified: "✓ Plakat Resmi Terverifikasi ({venue}) — ditandatangani secara offline.",
      trust_tampered: "⚠ PERINGATAN: Tanda tangan QR diubah atau palsu! Jangan percaya stiker ini.",
      trust_jump: "⚠ Lonjakan lokasi terdeteksi ({dist}) — periksa papan penunjuk dinding.",
      gm_header: "📍 Petunjuk Kedatangan Tepat ({name})",
      gm_step: "Langkah {n}",
      gm_floor: "Lantai {floor}",
      gm_note: "Catatan: {note}",
      gm_cta: "Buka peta 1-ketuk & panduan 3D dalam ruangan (otomatis terjemahkan):",
      gm_footer: "Bekerja offline di parkiran basemen & tangga — tanpa instal aplikasi."
    }
  };

  // Extended Modern App UI, Pin Card, Floor Bar, Settings & Airport/RTL Strings across all 12 languages
  const EXTRA_STRINGS = {
    en: {
      btn_locations: "Venues", btn_saved: "Saved", btn_directions: "Directions",
      btn_park: "Park", btn_car: "Car", btn_map_builder: "Map Builder", btn_map_builder_ai: "Map Builder (AI)",
      btn_directory: "Places", btn_fastest: "Fastest", btn_lifts_only: "Lifts only", btn_search_tab: "Search",
      btn_resume: "Resume", btn_snap_sign: "Snap Sign", btn_search_outside: "Search outside", btn_scope_here: "Scope here",
      lbl_inside: "Inside", ph_search_inside: "Search inside…",
      cat_dining: "Dining", cat_taxi: "Pickup", cat_pickup_exits: "Pickup / Exits", cat_toilet: "Toilets", cat_pharmacy: "Pharmacy",
      cat_parking: "Parking", cat_lift: "Lifts", cat_cafe: "Cafes", cat_prayer: "Prayer", cat_entrance: "Exits", cat_aed: "AED", cat_only_suffix: "Only",
      cat_accessible_toilet: "Accessible WC", cat_taxi_pickup: "Taxi Pickup", cat_first_aid: "First Aid", cat_security: "Security",
      arr_nearest_toilet: "Nearest Toilet", arr_meet_here: "Meet Here", arr_rate_prompt: "Did this route get you there?", arr_rated_thanks: "Thanks for rating this route!", arr_spot_issue: "Spot issue?", btn_yes: "Yes", btn_issue: "Issue", dp_boarding_time: "Boarding / appt time", arr_back_to_car: "Back to Car", arr_parking: "Parking", arr_nearest_exit: "Nearest Exit", arr_nearest_taxi: "Nearest Taxi", arr_clear_car: "Clear Saved Car", micro_moved: "Moved", micro_closed: "Closed", micro_lift_broken: "Lift broken", micro_wrong_floor: "Wrong floor", lbl_zone: "Zone:", hrs_open: "Open", hrs_open_24h: "Open 24h", hrs_closed: "Closed", hrs_closes: "Closes", hrs_opens: "Opens", ac_recent: "Recent", arr_walk_back: "Walk back to", dp_where_start: "Where are you starting?", dp_tap_where_standing: "Tap where you're standing on the map", dp_tap_where_sub: "Or search a nearby shop or landmark in From above.", dp_pick_on_map: "Pick on Map", wf_step_free_short: "Step-free", wf_arrived_chk: "Arrived ✓", wf_issue_ph: "What went wrong? (e.g. door locked, lift out, moved…)", btn_send: "Send", wf_report_step: "Report step", wf_pitstop_lbl: "Add quick pitstop along route", pc_report_issue: "Report issue", pc_live_meet: "Live Meet",
      dpq_open: "Open on phone", dpq_scan_route: "Scan route", dpq_scan_pin: "Scan pin", dpq_foot: "Scan · No app install", dpq_pill: "Phone QR",
      dir_step_free: "Step-free", dir_suggested: "Suggested", dir_steps_btn: "Steps", dir_map_btn: "Map", dir_start_3d: "Start Navigation", dir_step_sg: "step", dir_step_pl: "steps",
      set_largetext: "Large text", set_feedback: "Send Feedback / Report Issue",
      set_storage_title: "Storage & Cache Manager", set_storage_calc: "Calculating…",
      set_clr_tiles: "Clear Map Tiles", set_clr_recents: "Clear Recents & Trail",
      set_offline_streets: "Offline Streets", set_free_ram: "Free Memory Now",
      set_cached_venues: "Cached Venues", set_clr_unpinned: "Clear All Unpinned Venues",
      set_low_mem: "Low-Memory / Data-Saver",
      welcome_lead: "Find your way indoors:", welcome_near_me: "Near Me", welcome_airport: "Airport 3D", welcome_hospital: "Hospital", welcome_mall: "Mall",
      fl_lbl: "Floor", fl_b1: "B1", fl_ground: "Ground", fl_1: "Floor 1", fl_2: "Floor 2", fl_3: "Floor 3", fl_other: "Other …",
      spot_quick_ph: "Add gate, shop, or landmark (e.g. Gate C14, Lamp Bear)...",
      unmapped_cta: "✨ No indoor map here yet — Map this building in 10s (AI)",
      act_im_here: "I'm Here", act_you_are_here: "You're Here", act_dir_to_here: "Directions to Here", act_dir_from_here: "Directions from Here",
      act_save: "Save", act_saved: "Saved",
      sh_tab_link: "Link", sh_tab_embed: "Code / Embed", sh_tab_qr: "QR Code",
      sh_copy_prompt: "Copy this link to share the pin", sh_include_route: "Include active From → To route chain",
      sh_offline_code: "Offline IndoorStep Code", sh_embed_lbl: "Embed live map on any webpage", sh_copy_embed: "Copy Embed HTML",
      scan_manual_ph: "Type or paste code (e.g. GBLON-...)", scan_paste: "Paste QR", scan_nfc_short: "Tap NFC",
      scan_haptics: "Haptic pulse & chime on scan", scan_try_demo: "Try a sample QR scan",
      wf_walk_view: "Walk View", wf_back_2d: "← Back to 2D Directions", wf_full_3d: "⛶ Full 3D",
      map_building_ai: "✨ Map a Building (AI)",
      set_title: "Settings", set_a11y: "Accessibility", set_contrast: "Enable high contrast mode",
      set_stepfree: "Avoid stairs & escalators (Lifts only)", set_owner_tools: "Show venue owner tools",
      set_lang: "Language", set_units: "Distance units", set_units_auto: "Auto (by location)", set_units_metric: "Meters / Kilometers", set_units_imperial: "Feet / Miles",
      set_appearance: "Appearance", set_theme_auto: "Auto", set_theme_light: "Light", set_theme_dark: "Dark",
      set_pin_fmt: "Pin code format", set_offline_maps: "Offline Maps", set_offline_compass: "Offline Compass",
      set_area_dir: "Area Directory", set_terms: "Terms & Safety Disclaimer", set_privacy: "Privacy & Licenses ↗", btn_close: "Close"
    },
    ar: {
      btn_locations: "المواقع", btn_saved: "المحفوظات", btn_directions: "الاتجاهات",
      btn_park: "موقف", btn_car: "سيارتي", btn_map_builder: "منشئ الخرائط", btn_map_builder_ai: "منشئ الخرائط (AI)",
      btn_directory: "الأماكن", btn_fastest: "الأسرع", btn_lifts_only: "مصاعد فقط", btn_search_tab: "بحث",
      btn_resume: "متابعة", btn_snap_sign: "صوّر اللوحة", btn_search_outside: "بحث في الخارج", btn_scope_here: "حصر هنا",
      lbl_inside: "داخل", ph_search_inside: "ابحث بالداخل…",
      cat_dining: "مطاعم", cat_taxi: "تاكسي", cat_pickup_exits: "تاكسي / مخارج", cat_toilet: "دورات المياه", cat_pharmacy: "صيدلية",
      cat_parking: "مواقف", cat_lift: "مصاعد", cat_cafe: "مقاهي", cat_prayer: "مصلى", cat_entrance: "مخارج", cat_aed: "إسعاف", cat_only_suffix: "فقط",
      cat_accessible_toilet: "دورة مياه مجهزة", cat_taxi_pickup: "تاكسي", cat_first_aid: "إسعافات أولية", cat_security: "أمن",
      arr_nearest_toilet: "أقرب دورة مياه", arr_meet_here: "التقِ بي هنا", arr_rate_prompt: "هل أوصلك هذا المسار؟", arr_rated_thanks: "شكراً لتقييمك هذا المسار!", arr_spot_issue: "مشكلة بالمكان؟", btn_yes: "نعم", btn_issue: "مشكلة", dp_boarding_time: "وقت الصعود / الموعد", arr_back_to_car: "العودة للسيارة", arr_parking: "موقف السيارات", arr_nearest_exit: "أقرب مخرج", arr_nearest_taxi: "أقرب تاكسي", arr_clear_car: "مسح موقع السيارة", micro_moved: "انتقل", micro_closed: "مغلق", micro_lift_broken: "المصعد معطل", micro_wrong_floor: "طابق خاطئ", lbl_zone: "المنطقة:", hrs_open: "مفتوح", hrs_open_24h: "مفتوح 24 ساعة", hrs_closed: "مغلق", hrs_closes: "يغلق", hrs_opens: "يفتح", ac_recent: "الأخيرة", arr_walk_back: "العودة إلى", dp_where_start: "من أين تبدأ؟", dp_tap_where_standing: "انقر مكان وقوفك على الخريطة", dp_tap_where_sub: "أو ابحث عن متجر أو معلم قريب في حقل البداية أعلاه.", dp_pick_on_map: "اختر على الخريطة", wf_step_free_short: "بلا سلالم", wf_arrived_chk: "وصلت ✓", wf_issue_ph: "ما المشكلة؟ (مثل: باب مغلق، مصعد معطل، انتقل…)", btn_send: "إرسال", wf_report_step: "الإبلاغ عن خطوة", wf_pitstop_lbl: "أضف توقفاً سريعاً على المسار", pc_report_issue: "الإبلاغ عن مشكلة", pc_live_meet: "لقاء مباشر",
      dpq_open: "افتح على الهاتف", dpq_scan_route: "امسح المسار", dpq_scan_pin: "امسح الموقع", dpq_foot: "امسح · بدون تطبيق", dpq_pill: "QR للهاتف",
      dir_step_free: "بلا سلالم", dir_suggested: "مقترح", dir_steps_btn: "الخطوات", dir_map_btn: "الخريطة", dir_start_3d: "بدء الملاحة 3D", dir_step_sg: "خطوة", dir_step_pl: "خطوات",
      set_largetext: "نص كبير", set_feedback: "إرسال ملاحظات / إبلاغ عن مشكلة",
      set_storage_title: "إدارة التخزين والذاكرة المؤقتة", set_storage_calc: "جاري الحساب…",
      set_clr_tiles: "مسح خرائط الذاكرة", set_clr_recents: "مسح السجل والمسار",
      set_offline_streets: "شوارع دون إنترنت", set_free_ram: "تحرير الذاكرة الآن",
      set_cached_venues: "الأماكن المحفوظة", set_clr_unpinned: "مسح الأماكن غير المثبتة",
      set_low_mem: "توفير الذاكرة والبيانات",
      welcome_lead: "تجوّل داخل المباني بسهولة:", welcome_near_me: "قربي", welcome_airport: "المطار 3D", welcome_hospital: "مستشفى", welcome_mall: "مول",
      fl_lbl: "الطابق", fl_b1: "سرداب 1", fl_ground: "أرضي", fl_1: "طابق 1", fl_2: "طابق 2", fl_3: "طابق 3", fl_other: "أخرى …",
      spot_quick_ph: "أضف بوابة أو متجر أو معلم (مثل Gate C14)...",
      unmapped_cta: "✨ لا توجد خريطة داخلية هنا — أنشئها بالذكاء الاصطناعي في 10 ثوانٍ",
      act_im_here: "أنا هنا", act_you_are_here: "أنت هنا", act_dir_to_here: "الاتجاهات إلى هنا", act_dir_from_here: "الاتجاهات من هنا",
      act_save: "حفظ", act_saved: "محفوظ",
      sh_tab_link: "رابط", sh_tab_embed: "رمز / تضمين", sh_tab_qr: "رمز QR",
      sh_copy_prompt: "انسخ هذا الرابط لمشاركة الموقع", sh_include_route: "تضمين المسار النشط (من ← إلى)",
      sh_offline_code: "رمز IndoorStep دون إنترنت", sh_embed_lbl: "تضمين الخريطة في أي موقع", sh_copy_embed: "نسخ كود التضمين",
      scan_manual_ph: "اكتب أو الصق الرمز (مثل GBLON-...)", scan_paste: "لصق QR", scan_nfc_short: "لمس NFC",
      scan_haptics: "اهتزاز وصوت خفيف عند المسح", scan_try_demo: "جرّب مسح رمز تجريبي",
      wf_walk_view: "منظور المشي", wf_back_2d: "→ العودة للخريطة 2D", wf_full_3d: "⛶ ملء الشاشة 3D",
      map_building_ai: "✨ رسم مبنى بالذكاء الاصطناعي",
      set_title: "الإعدادات", set_a11y: "إمكانية الوصول", set_contrast: "تفعيل التباين العالي",
      set_stepfree: "تجنّب السلالم والعوائق", set_owner_tools: "إظهار أدوات مالكي المباني والإدارة",
      set_lang: "اللغة", set_units: "وحدات المسافة", set_units_auto: "تلقائي (حسب الموقع)", set_units_metric: "متر / كيلومتر", set_units_imperial: "قدم / ميل",
      set_appearance: "المظهر", set_theme_auto: "تلقائي", set_theme_light: "فاتح", set_theme_dark: "داكن",
      set_pin_fmt: "صيغة الرمز", set_offline_maps: "خرائط دون إنترنت", set_offline_compass: "بوصلة دون إنترنت",
      set_area_dir: "دليل المباني", set_terms: "الشروط وإخلاء المسؤولية", set_privacy: "الخصوصية والتراخيص ↗", btn_close: "إغلاق"
    },
    es: {
      btn_locations: "Recintos", btn_saved: "Guardados", btn_directions: "Indicaciones",
      btn_park: "Aparcar", btn_car: "Coche", btn_map_builder: "Editor de Mapas", btn_map_builder_ai: "Editor de Mapas (IA)",
      btn_directory: "Lugares", btn_fastest: "Más rápida", btn_lifts_only: "Solo ascensores", btn_search_tab: "Buscar",
      btn_resume: "Reanudar", btn_snap_sign: "Foto señal", btn_search_outside: "Buscar fuera", btn_scope_here: "Limitar aquí",
      lbl_inside: "Dentro de", ph_search_inside: "Buscar dentro…",
      cat_dining: "Restaurantes", cat_taxi: "Taxi", cat_pickup_exits: "Taxi / Salidas", cat_toilet: "Aseos", cat_pharmacy: "Farmacia",
      cat_parking: "Parking", cat_lift: "Ascensores", cat_cafe: "Cafés", cat_prayer: "Oración", cat_entrance: "Salidas", cat_aed: "DEA", cat_only_suffix: "solo",
      cat_accessible_toilet: "Aseo adaptado", cat_taxi_pickup: "Parada taxi", cat_first_aid: "Primeros auxilios", cat_security: "Seguridad",
      arr_nearest_toilet: "Aseo cercano", arr_meet_here: "Quedar aquí", arr_rate_prompt: "¿Te guió bien la ruta?", arr_rated_thanks: "¡Gracias por valorar esta ruta!", arr_spot_issue: "¿Algún problema?", btn_yes: "Sí", btn_issue: "Problema", dp_boarding_time: "Hora de embarque / cita", arr_back_to_car: "Volver al coche", arr_parking: "Aparcamiento", arr_nearest_exit: "Salida cercana", arr_nearest_taxi: "Taxi cercano", arr_clear_car: "Borrar coche guardado", micro_moved: "Reubicado", micro_closed: "Cerrado", micro_lift_broken: "Ascensor averiado", micro_wrong_floor: "Planta errónea", lbl_zone: "Zona:", hrs_open: "Abierto", hrs_open_24h: "Abierto 24h", hrs_closed: "Cerrado", hrs_closes: "Cierra", hrs_opens: "Abre", ac_recent: "Recientes", arr_walk_back: "Volver a", dp_where_start: "¿Desde dónde sales?", dp_tap_where_standing: "Toca dónde estás en el mapa", dp_tap_where_sub: "O busca una tienda o referencia cercana arriba.", dp_pick_on_map: "Elegir en el mapa", wf_step_free_short: "Sin escaleras", wf_arrived_chk: "Llegaste ✓", wf_issue_ph: "¿Qué ocurrió? (ej. puerta cerrada, ascensor averiado…)", btn_send: "Enviar", wf_report_step: "Reportar paso", wf_pitstop_lbl: "Añadir parada rápida en la ruta", pc_report_issue: "Reportar problema", pc_live_meet: "Encuentro en vivo",
      dpq_open: "Abrir en móvil", dpq_scan_route: "Escanear ruta", dpq_scan_pin: "Escanear pin", dpq_foot: "Escanear · Sin app", dpq_pill: "QR móvil",
      dir_step_free: "Sin escaleras", dir_suggested: "Sugerida", dir_steps_btn: "Pasos", dir_map_btn: "Mapa", dir_start_3d: "Iniciar guía 3D", dir_step_sg: "paso", dir_step_pl: "pasos",
      set_largetext: "Texto grande", set_feedback: "Enviar comentarios / Reportar",
      set_storage_title: "Almacenamiento y caché", set_storage_calc: "Calculando…",
      set_clr_tiles: "Borrar mosaicos", set_clr_recents: "Borrar historial y rastro",
      set_offline_streets: "Calles sin conexión", set_free_ram: "Liberar memoria",
      set_cached_venues: "Lugares en caché", set_clr_unpinned: "Borrar no fijados", set_low_mem: "Modo ahorro de memoria",
      welcome_lead: "Oriéntate en interiores:", welcome_near_me: "Cerca", welcome_airport: "Aeropuerto 3D", welcome_hospital: "Hospital", welcome_mall: "Centro",
      fl_lbl: "Planta", fl_b1: "S1", fl_ground: "Baja", fl_1: "Planta 1", fl_2: "Planta 2", fl_3: "Planta 3", fl_other: "Otra …",
      spot_quick_ph: "Añade puerta, tienda o lugar (ej. Gate C14)...",
      unmapped_cta: "✨ Sin mapa interior aún — Mapéalo en 10s (IA)",
      act_im_here: "Estoy aquí", act_you_are_here: "Estás aquí", act_dir_to_here: "Cómo llegar", act_dir_from_here: "Salir de aquí",
      act_save: "Guardar", act_saved: "Guardado",
      sh_tab_link: "Enlace", sh_tab_embed: "Código", sh_tab_qr: "QR",
      sh_copy_prompt: "Copia este enlace para compartir el punto", sh_include_route: "Incluir ruta activa (Origen → Destino)",
      sh_offline_code: "Código IndoorStep sin conexión", sh_embed_lbl: "Insertar mapa en cualquier web", sh_copy_embed: "Copiar HTML",
      scan_manual_ph: "Escribe o pega pin (ej. GBLON-...)", scan_paste: "Pegar QR", scan_nfc_short: "NFC",
      scan_haptics: "Vibración y aviso al escanear", scan_try_demo: "Probar escaneo de muestra",
      wf_walk_view: "Vista a pie", wf_back_2d: "← Volver a 2D", wf_full_3d: "⛶ 3D Completo",
      map_building_ai: "✨ Mapear edificio (IA)",
      set_title: "Ajustes", set_a11y: "Accesibilidad", set_contrast: "Modo alto contraste",
      set_stepfree: "Evitar escaleras y obstáculos", set_owner_tools: "Mostrar herramientas de administración",
      set_lang: "Idioma", set_units: "Unidades", set_units_auto: "Automático (según ubicación)", set_units_metric: "Metros / Kilómetros", set_units_imperial: "Pies / Millas",
      set_appearance: "Apariencia", set_theme_auto: "Auto", set_theme_light: "Claro", set_theme_dark: "Oscuro",
      set_pin_fmt: "Formato de código", set_offline_maps: "Mapas sin conexión", set_offline_compass: "Brújula offline",
      set_area_dir: "Directorio", set_terms: "Términos y seguridad", set_privacy: "Privacidad y licencias ↗", btn_close: "Cerrar"
    },
    fr: {
      btn_locations: "Sites", btn_saved: "Enregistrés", btn_directions: "Itinéraire",
      btn_park: "Garer", btn_car: "Voiture", btn_map_builder: "Créateur de plans", btn_map_builder_ai: "Créateur de plans (IA)",
      btn_directory: "Lieux", btn_fastest: "Plus rapide", btn_lifts_only: "Ascenseurs seuls", btn_search_tab: "Rechercher",
      btn_resume: "Reprendre", btn_snap_sign: "Photo panneau", btn_search_outside: "Chercher dehors", btn_scope_here: "Limiter ici",
      lbl_inside: "Dans", ph_search_inside: "Rechercher dedans…",
      cat_dining: "Restauration", cat_taxi: "Taxi", cat_pickup_exits: "Taxi / Sorties", cat_toilet: "Toilettes", cat_pharmacy: "Pharmacie",
      cat_parking: "Parking", cat_lift: "Ascenseurs", cat_cafe: "Cafés", cat_prayer: "Prière", cat_entrance: "Sorties", cat_aed: "DAE", cat_only_suffix: "seul",
      cat_accessible_toilet: "WC PMR", cat_taxi_pickup: "Station taxi", cat_first_aid: "Premiers secours", cat_security: "Sécurité",
      arr_nearest_toilet: "Toilettes proches", arr_meet_here: "Retrouve-moi ici", arr_rate_prompt: "Cet itinéraire vous a-t-il guidé ?", arr_rated_thanks: "Merci pour votre avis !", arr_spot_issue: "Signaler un souci ?", btn_yes: "Oui", btn_issue: "Souci", dp_boarding_time: "Heure d'embarquement / RDV", arr_back_to_car: "Retour à la voiture", arr_parking: "Parking", arr_nearest_exit: "Sortie proche", arr_nearest_taxi: "Taxi proche", arr_clear_car: "Effacer la voiture", micro_moved: "Déplacé", micro_closed: "Fermé", micro_lift_broken: "Ascenseur en panne", micro_wrong_floor: "Mauvais étage", lbl_zone: "Zone :", hrs_open: "Ouvert", hrs_open_24h: "Ouvert 24h/24", hrs_closed: "Fermé", hrs_closes: "Ferme à", hrs_opens: "Ouvre à", ac_recent: "Récents", arr_walk_back: "Retour vers", dp_where_start: "D'où partez-vous ?", dp_tap_where_standing: "Touchez votre position sur la carte", dp_tap_where_sub: "Ou recherchez une boutique proche ci-dessus.", dp_pick_on_map: "Choisir sur la carte", wf_step_free_short: "Sans escalier", wf_arrived_chk: "Arrivé ✓", wf_issue_ph: "Quel problème ? (porte fermée, ascenseur en panne…)", btn_send: "Envoyer", wf_report_step: "Signaler l'étape", wf_pitstop_lbl: "Ajouter un arrêt rapide sur le trajet", pc_report_issue: "Signaler", pc_live_meet: "RDV en direct",
      dpq_open: "Ouvrir sur mobile", dpq_scan_route: "Scanner trajet", dpq_scan_pin: "Scanner point", dpq_foot: "Scanner · Sans app", dpq_pill: "QR mobile",
      dir_step_free: "Sans marches", dir_suggested: "Suggéré", dir_steps_btn: "Étapes", dir_map_btn: "Carte", dir_start_3d: "Démarrer guide 3D", dir_step_sg: "étape", dir_step_pl: "étapes",
      set_largetext: "Grand texte", set_feedback: "Envoyer un avis / Signaler",
      set_storage_title: "Stockage et cache", set_storage_calc: "Calcul…",
      set_clr_tiles: "Vider tuiles carte", set_clr_recents: "Effacer récents",
      set_offline_streets: "Rues hors ligne", set_free_ram: "Libérer mémoire",
      set_cached_venues: "Lieux en cache", set_clr_unpinned: "Vider lieux non épinglés", set_low_mem: "Économie mémoire / données",
      welcome_lead: "Trouvez votre chemin à l'intérieur :", welcome_near_me: "Autour", welcome_airport: "Aéroport 3D", welcome_hospital: "Hôpital", welcome_mall: "Centre",
      fl_lbl: "Étage", fl_b1: "SS1", fl_ground: "RDC", fl_1: "Étage 1", fl_2: "Étage 2", fl_3: "Étage 3", fl_other: "Autre …",
      spot_quick_ph: "Ajouter porte, boutique ou repère (ex. Gate C14)...",
      unmapped_cta: "✨ Pas encore de plan — Cartographier en 10s (IA)",
      act_im_here: "Je suis ici", act_you_are_here: "Vous êtes ici", act_dir_to_here: "Itinéraire ici", act_dir_from_here: "Partir d'ici",
      act_save: "Enregistrer", act_saved: "Enregistré",
      sh_tab_link: "Lien", sh_tab_embed: "Code", sh_tab_qr: "QR",
      sh_copy_prompt: "Copiez ce lien pour partager le point", sh_include_route: "Inclure l'itinéraire actif",
      sh_offline_code: "Code IndoorStep hors ligne", sh_embed_lbl: "Intégrer la carte sur une page", sh_copy_embed: "Copier HTML",
      scan_manual_ph: "Saisir ou coller un code (ex. GBLON-...)", scan_paste: "Coller QR", scan_nfc_short: "NFC",
      scan_haptics: "Vibration et bip au scan", scan_try_demo: "Essayer un scan démo",
      wf_walk_view: "Vue piéton", wf_back_2d: "← Retour 2D", wf_full_3d: "⛶ Plein 3D",
      map_building_ai: "✨ Cartographier (IA)",
      set_title: "Paramètres", set_a11y: "Accessibilité", set_contrast: "Mode contraste élevé",
      set_stepfree: "Éviter les escaliers", set_owner_tools: "Afficher les outils gestionnaire",
      set_lang: "Langue", set_units: "Unités", set_units_auto: "Auto (selon le lieu)", set_units_metric: "Mètres / Kilomètres", set_units_imperial: "Pieds / Miles",
      set_appearance: "Apparence", set_theme_auto: "Auto", set_theme_light: "Clair", set_theme_dark: "Sombre",
      set_pin_fmt: "Format du code", set_offline_maps: "Cartes hors ligne", set_offline_compass: "Boussole hors ligne",
      set_area_dir: "Annuaire", set_terms: "Conditions & sécurité", set_privacy: "Confidentialité ↗", btn_close: "Fermer"
    },
    de: {
      btn_locations: "Gebäude", btn_saved: "Gespeichert", btn_directions: "Route",
      btn_park: "Parken", btn_car: "Auto", btn_map_builder: "Karten-Editor", btn_map_builder_ai: "Karten-Editor (KI)",
      btn_directory: "Orte", btn_fastest: "Schnellste", btn_lifts_only: "Nur Aufzüge", btn_search_tab: "Suche",
      btn_resume: "Fortsetzen", btn_snap_sign: "Schild scannen", btn_search_outside: "Außerhalb suchen", btn_scope_here: "Hier bleiben",
      lbl_inside: "In", ph_search_inside: "Drinnen suchen…",
      cat_dining: "Essen", cat_taxi: "Taxi", cat_pickup_exits: "Taxi / Ausgänge", cat_toilet: "WC", cat_pharmacy: "Apotheke",
      cat_parking: "Parken", cat_lift: "Aufzüge", cat_cafe: "Cafés", cat_prayer: "Gebet", cat_entrance: "Ausgänge", cat_aed: "AED", cat_only_suffix: "nur",
      cat_accessible_toilet: "Barrierefreies WC", cat_taxi_pickup: "Taxistand", cat_first_aid: "Erste Hilfe", cat_security: "Sicherheit",
      arr_nearest_toilet: "Nächstes WC", arr_meet_here: "Hier treffen", arr_rate_prompt: "Hat die Route gepasst?", arr_rated_thanks: "Danke für Ihr Feedback!", arr_spot_issue: "Problem melden?", btn_yes: "Ja", btn_issue: "Problem", dp_boarding_time: "Boarding- / Terminzeit", arr_back_to_car: "Zurück zum Auto", arr_parking: "Parkplatz", arr_nearest_exit: "Nächster Ausgang", arr_nearest_taxi: "Nächstes Taxi", arr_clear_car: "Auto löschen", micro_moved: "Umgezogen", micro_closed: "Geschlossen", micro_lift_broken: "Aufzug defekt", micro_wrong_floor: "Falsche Etage", lbl_zone: "Zone:", hrs_open: "Geöffnet", hrs_open_24h: "24 Std. geöffnet", hrs_closed: "Geschlossen", hrs_closes: "Schließt", hrs_opens: "Öffnet", ac_recent: "Zuletzt", arr_walk_back: "Zurück zu", dp_where_start: "Wo starten Sie?", dp_tap_where_standing: "Tippen Sie Ihren Standort auf der Karte an", dp_tap_where_sub: "Oder suchen Sie oben nach einem nahen Geschäft.", dp_pick_on_map: "Auf Karte wählen", wf_step_free_short: "Stufenfrei", wf_arrived_chk: "Angekommen ✓", wf_issue_ph: "Was stimmte nicht? (Tür zu, Aufzug defekt…)", btn_send: "Senden", wf_report_step: "Schritt melden", wf_pitstop_lbl: "Kurzen Zwischenstopp hinzufügen", pc_report_issue: "Problem melden", pc_live_meet: "Live-Treffpunkt",
      dpq_open: "Auf Handy öffnen", dpq_scan_route: "Route scannen", dpq_scan_pin: "Pin scannen", dpq_foot: "Scannen · Ohne App", dpq_pill: "Handy-QR",
      dir_step_free: "Barrierefrei", dir_suggested: "Empfohlen", dir_steps_btn: "Schritte", dir_map_btn: "Karte", dir_start_3d: "3D-Navigation starten", dir_step_sg: "Schritt", dir_step_pl: "Schritte",
      set_largetext: "Großer Text", set_feedback: "Feedback senden / Melden",
      set_storage_title: "Speicher & Cache", set_storage_calc: "Berechne…",
      set_clr_tiles: "Kartenkacheln leeren", set_clr_recents: "Verlauf löschen",
      set_offline_streets: "Offline-Straßen", set_free_ram: "Speicher freigeben",
      set_cached_venues: "Gespeicherte Orte", set_clr_unpinned: "Unfixierte Orte leeren", set_low_mem: "Speicher- / Datensparmodus",
      welcome_lead: "Indoor-Navigation starten:", welcome_near_me: "In der Nähe", welcome_airport: "Flughafen 3D", welcome_hospital: "Klinik", welcome_mall: "Center",
      fl_lbl: "Etage", fl_b1: "UG1", fl_ground: "EG", fl_1: "1. OG", fl_2: "2. OG", fl_3: "3. OG", fl_other: "Andere …",
      spot_quick_ph: "Gate, Laden oder Ort (z. B. Gate C14)...",
      unmapped_cta: "✨ Noch keine Indoor-Karte — In 10s per KI erstellen",
      act_im_here: "Ich bin hier", act_you_are_here: "Sie sind hier", act_dir_to_here: "Route hierher", act_dir_from_here: "Route ab hier",
      act_save: "Speichern", act_saved: "Gespeichert",
      sh_tab_link: "Link", sh_tab_embed: "Code", sh_tab_qr: "QR-Code",
      sh_copy_prompt: "Link kopieren zum Teilen", sh_include_route: "Aktive Route einschließen",
      sh_offline_code: "Offline-IndoorStep-Code", sh_embed_lbl: "Karte auf Webseite einbetten", sh_copy_embed: "HTML kopieren",
      scan_manual_ph: "Code eingeben/einfügen (z. B. GBLON-...)", scan_paste: "Einfügen", scan_nfc_short: "NFC",
      scan_haptics: "Vibration & Ton beim Scannen", scan_try_demo: "Beispiel-Scan testen",
      wf_walk_view: "Fußgänger", wf_back_2d: "← Zurück zu 2D", wf_full_3d: "⛶ Vollbild 3D",
      map_building_ai: "✨ Gebäude kartieren (KI)",
      set_title: "Einstellungen", set_a11y: "Barrierefreiheit", set_contrast: "Hoher Kontrast",
      set_stepfree: "Treppen & Hindernisse vermeiden", set_owner_tools: "Admin- & Betreiber-Tools zeigen",
      set_lang: "Sprache", set_units: "Einheiten", set_units_auto: "Automatisch (nach Ort)", set_units_metric: "Meter / Kilometer", set_units_imperial: "Fuß / Meilen",
      set_appearance: "Design", set_theme_auto: "Auto", set_theme_light: "Hell", set_theme_dark: "Dunkel",
      set_pin_fmt: "Code-Format", set_offline_maps: "Offline-Karten", set_offline_compass: "Offline-Kompass",
      set_area_dir: "Verzeichnis", set_terms: "Nutzung & Sicherheit", set_privacy: "Datenschutz ↗", btn_close: "Schließen"
    },
    pt: {
      btn_locations: "Espaços", btn_saved: "Salvos", btn_directions: "Rotas",
      btn_park: "Estacionar", btn_car: "Carro", btn_map_builder: "Editor de Mapas", btn_map_builder_ai: "Editor de Mapas (IA)",
      btn_directory: "Locais", btn_fastest: "Mais rápida", btn_lifts_only: "Só elevadores", btn_search_tab: "Buscar",
      btn_resume: "Retomar", btn_snap_sign: "Foto placa", btn_search_outside: "Buscar fora", btn_scope_here: "Focar aqui",
      lbl_inside: "Dentro de", ph_search_inside: "Buscar dentro…",
      cat_dining: "Comida", cat_taxi: "Táxi", cat_pickup_exits: "Táxi / Saídas", cat_toilet: "Banheiros", cat_pharmacy: "Farmácia",
      cat_parking: "Estacionamento", cat_lift: "Elevadores", cat_cafe: "Cafés", cat_prayer: "Oração", cat_entrance: "Saídas", cat_aed: "DEA", cat_only_suffix: "só",
      cat_accessible_toilet: "WC acessível", cat_taxi_pickup: "Ponto de táxi", cat_first_aid: "Primeiros socorros", cat_security: "Segurança",
      arr_nearest_toilet: "Banheiro próximo", arr_meet_here: "Me encontre aqui", arr_rate_prompt: "Esta rota levou você lá?", arr_rated_thanks: "Obrigado pela avaliação!", arr_spot_issue: "Algum problema?", btn_yes: "Sim", btn_issue: "Problema", dp_boarding_time: "Hora de embarque / consulta", arr_back_to_car: "Voltar ao carro", arr_parking: "Estacionamento", arr_nearest_exit: "Saída próxima", arr_nearest_taxi: "Táxi próximo", arr_clear_car: "Limpar carro salvo", micro_moved: "Mudou de local", micro_closed: "Fechado", micro_lift_broken: "Elevador quebrado", micro_wrong_floor: "Andar errado", lbl_zone: "Zona:", hrs_open: "Aberto", hrs_open_24h: "Aberto 24h", hrs_closed: "Fechado", hrs_closes: "Fecha", hrs_opens: "Abre", ac_recent: "Recentes", arr_walk_back: "Voltar para", dp_where_start: "De onde você está saindo?", dp_tap_where_standing: "Toque onde você está no mapa", dp_tap_where_sub: "Ou busque uma loja próxima no campo acima.", dp_pick_on_map: "Escolher no mapa", wf_step_free_short: "Sem escadas", wf_arrived_chk: "Chegou ✓", wf_issue_ph: "O que houve? (porta trancada, elevador parado…)", btn_send: "Enviar", wf_report_step: "Reportar etapa", wf_pitstop_lbl: "Adicionar parada rápida na rota", pc_report_issue: "Reportar problema", pc_live_meet: "Encontro ao vivo",
      dpq_open: "Abrir no celular", dpq_scan_route: "Escanear rota", dpq_scan_pin: "Escanear pin", dpq_foot: "Escanear · Sem app", dpq_pill: "QR celular",
      dir_step_free: "Sem escadas", dir_suggested: "Sugerida", dir_steps_btn: "Passos", dir_map_btn: "Mapa", dir_start_3d: "Iniciar guia 3D", dir_step_sg: "passo", dir_step_pl: "passos",
      set_largetext: "Texto grande", set_feedback: "Enviar feedback / Relatar",
      set_storage_title: "Armazenamento e cache", set_storage_calc: "Calculando…",
      set_clr_tiles: "Limpar blocos do mapa", set_clr_recents: "Limpar recentes",
      set_offline_streets: "Ruas offline", set_free_ram: "Liberar memória",
      set_cached_venues: "Locais em cache", set_clr_unpinned: "Limpar não fixados", set_low_mem: "Economia de memória",
      welcome_lead: "Navegue em interiores:", welcome_near_me: "Perto", welcome_airport: "Aeroporto 3D", welcome_hospital: "Hospital", welcome_mall: "Shopping",
      fl_lbl: "Andar", fl_b1: "S1", fl_ground: "Térreo", fl_1: "1º Andar", fl_2: "2º Andar", fl_3: "3º Andar", fl_other: "Outro …",
      spot_quick_ph: "Portão, loja ou referência (ex. Gate C14)...",
      unmapped_cta: "✨ Sem mapa interno ainda — Mapear em 10s (IA)",
      act_im_here: "Estou aqui", act_you_are_here: "Você está aqui", act_dir_to_here: "Rota até aqui", act_dir_from_here: "Sair daqui",
      act_save: "Salvar", act_saved: "Salvo",
      sh_tab_link: "Link", sh_tab_embed: "Código", sh_tab_qr: "QR",
      sh_copy_prompt: "Copie este link para compartilhar", sh_include_route: "Incluir rota ativa",
      sh_offline_code: "Código offline IndoorStep", sh_embed_lbl: "Incorporar mapa em site", sh_copy_embed: "Copiar HTML",
      scan_manual_ph: "Digite ou cole pin (ex. GBLON-...)", scan_paste: "Colar QR", scan_nfc_short: "NFC",
      scan_haptics: "Vibração e som ao escanear", scan_try_demo: "Testar scan de exemplo",
      wf_walk_view: "Modo a pé", wf_back_2d: "← Voltar para 2D", wf_full_3d: "⛶ 3D Total",
      map_building_ai: "✨ Mapear prédio (IA)",
      set_title: "Configurações", set_a11y: "Acessibilidade", set_contrast: "Alto contraste",
      set_stepfree: "Evitar escadas e obstáculos", set_owner_tools: "Mostrar ferramentas de gestão",
      set_lang: "Idioma", set_units: "Unidades", set_units_auto: "Automático (por local)", set_units_metric: "Metros / Quilômetros", set_units_imperial: "Pés / Milhas",
      set_appearance: "Aparência", set_theme_auto: "Auto", set_theme_light: "Claro", set_theme_dark: "Escuro",
      set_pin_fmt: "Formato do pin", set_offline_maps: "Mapas offline", set_offline_compass: "Bússola offline",
      set_area_dir: "Diretório", set_terms: "Termos e segurança", set_privacy: "Privacidade ↗", btn_close: "Fechar"
    },
    it: {
      btn_locations: "Strutture", btn_saved: "Salvati", btn_directions: "Indicazioni",
      btn_park: "Parcheggia", btn_car: "Auto", btn_map_builder: "Editor Mappe", btn_map_builder_ai: "Editor Mappe (IA)",
      btn_directory: "Luoghi", btn_fastest: "Più veloce", btn_lifts_only: "Solo ascensori", btn_search_tab: "Cerca",
      btn_resume: "Riprendi", btn_snap_sign: "Foto cartello", btn_search_outside: "Cerca fuori", btn_scope_here: "Limita qui",
      lbl_inside: "Dentro", ph_search_inside: "Cerca dentro…",
      cat_dining: "Ristoranti", cat_taxi: "Taxi", cat_pickup_exits: "Taxi / Uscite", cat_toilet: "Bagni", cat_pharmacy: "Farmacia",
      cat_parking: "Parcheggio", cat_lift: "Ascensori", cat_cafe: "Bar", cat_prayer: "Preghiera", cat_entrance: "Uscite", cat_aed: "DAE", cat_only_suffix: "solo",
      cat_accessible_toilet: "Bagno accessibile", cat_taxi_pickup: "Area taxi", cat_first_aid: "Primo soccorso", cat_security: "Sicurezza",
      arr_nearest_toilet: "Bagno vicino", arr_meet_here: "Incontriamoci qui", arr_rate_prompt: "Il percorso ti ha guidato bene?", arr_rated_thanks: "Grazie per la valutazione!", arr_spot_issue: "Segnala problema?", btn_yes: "Sì", btn_issue: "Problema", dp_boarding_time: "Orario imbarco / visita", arr_back_to_car: "Torna all'auto", arr_parking: "Parcheggio", arr_nearest_exit: "Uscita vicina", arr_nearest_taxi: "Taxi vicino", arr_clear_car: "Rimuovi auto salvata", micro_moved: "Spostato", micro_closed: "Chiuso", micro_lift_broken: "Ascensore guasto", micro_wrong_floor: "Piano errato", lbl_zone: "Zona:", hrs_open: "Aperto", hrs_open_24h: "Aperto 24h", hrs_closed: "Chiuso", hrs_closes: "Chiude", hrs_opens: "Apre", ac_recent: "Recenti", arr_walk_back: "Torna a", dp_where_start: "Da dove parti?", dp_tap_where_standing: "Tocca dove ti trovi sulla mappa", dp_tap_where_sub: "Oppure cerca un negozio vicino qui sopra.", dp_pick_on_map: "Scegli sulla mappa", wf_step_free_short: "Senza scale", wf_arrived_chk: "Arrivato ✓", wf_issue_ph: "Cosa non andava? (porta chiusa, ascensore guasto…)", btn_send: "Invia", wf_report_step: "Segnala tappa", wf_pitstop_lbl: "Aggiungi sosta rapida lungo il percorso", pc_report_issue: "Segnala problema", pc_live_meet: "Incontro live",
      dpq_open: "Apri su telefono", dpq_scan_route: "Scansiona rotta", dpq_scan_pin: "Scansiona pin", dpq_foot: "Scansiona · Senza app", dpq_pill: "QR telefono",
      dir_step_free: "Senza scale", dir_suggested: "Consigliato", dir_steps_btn: "Passi", dir_map_btn: "Mappa", dir_start_3d: "Avvia guida 3D", dir_step_sg: "passo", dir_step_pl: "passi",
      set_largetext: "Testo grande", set_feedback: "Invia feedback / Segnala",
      set_storage_title: "Archiviazione e cache", set_storage_calc: "Calcolo…",
      set_clr_tiles: "Svuota tile mappa", set_clr_recents: "Cancella recenti",
      set_offline_streets: "Strade offline", set_free_ram: "Libera memoria",
      set_cached_venues: "Luoghi in cache", set_clr_unpinned: "Svuota non fissati", set_low_mem: "Risparmio memoria / dati",
      welcome_lead: "Orientati al chiuso:", welcome_near_me: "Vicino", welcome_airport: "Aeroporto 3D", welcome_hospital: "Ospedale", welcome_mall: "Centro",
      fl_lbl: "Piano", fl_b1: "S1", fl_ground: "Terra", fl_1: "Piano 1", fl_2: "Piano 2", fl_3: "Piano 3", fl_other: "Altro …",
      spot_quick_ph: "Aggiungi gate, negozio o punto (es. Gate C14)...",
      unmapped_cta: "✨ Nessuna mappa interna — Crea in 10s (IA)",
      act_im_here: "Sono qui", act_you_are_here: "Sei qui", act_dir_to_here: "Indicazioni qui", act_dir_from_here: "Parti da qui",
      act_save: "Salva", act_saved: "Salvato",
      sh_tab_link: "Link", sh_tab_embed: "Codice", sh_tab_qr: "QR",
      sh_copy_prompt: "Copia il link per condividere", sh_include_route: "Includi percorso attivo",
      sh_offline_code: "Codice offline IndoorStep", sh_embed_lbl: "Incorpora mappa nel sito", sh_copy_embed: "Copia HTML",
      scan_manual_ph: "Scrivi o incolla pin (es. GBLON-...)", scan_paste: "Incolla QR", scan_nfc_short: "NFC",
      scan_haptics: "Vibrazione e suono alla scansione", scan_try_demo: "Prova una scansione demo",
      wf_walk_view: "Vista a piedi", wf_back_2d: "← Torna al 2D", wf_full_3d: "⛶ 3D Completo",
      map_building_ai: "✨ Mappa edificio (IA)",
      set_title: "Impostazioni", set_a11y: "Accessibilità", set_contrast: "Alto contrasto",
      set_stepfree: "Evita scale e ostacoli", set_owner_tools: "Mostra strumenti gestore",
      set_lang: "Lingua", set_units: "Unità", set_units_auto: "Automatico (per luogo)", set_units_metric: "Metri / Chilometri", set_units_imperial: "Piedi / Miglia",
      set_appearance: "Aspetto", set_theme_auto: "Auto", set_theme_light: "Chiaro", set_theme_dark: "Scuro",
      set_pin_fmt: "Formato codice", set_offline_maps: "Mappe offline", set_offline_compass: "Bussola offline",
      set_area_dir: "Elenco luoghi", set_terms: "Termini e sicurezza", set_privacy: "Privacy ↗", btn_close: "Chiudi"
    },
    ja: {
      btn_locations: "施設", btn_saved: "保存済み", btn_directions: "ルート案内",
      btn_park: "駐車", btn_car: "マイカー", btn_map_builder: "マップ作成", btn_map_builder_ai: "マップ作成 (AI)",
      btn_directory: "館内一覧", btn_fastest: "最短", btn_lifts_only: "エレベーターのみ", btn_search_tab: "検索",
      btn_resume: "再開", btn_snap_sign: "看板を撮影", btn_search_outside: "施設外を検索", btn_scope_here: "この施設内",
      lbl_inside: "館内", ph_search_inside: "館内を検索…",
      cat_dining: "飲食", cat_taxi: "タクシー", cat_pickup_exits: "乗り場・出口", cat_toilet: "トイレ", cat_pharmacy: "薬局",
      cat_parking: "駐車場", cat_lift: "エレベーター", cat_cafe: "カフェ", cat_prayer: "礼拝室", cat_entrance: "出口", cat_aed: "AED", cat_only_suffix: "のみ",
      cat_accessible_toilet: "多目的トイレ", cat_taxi_pickup: "タクシー乗り場", cat_first_aid: "救護室", cat_security: "警備",
      arr_nearest_toilet: "最寄りトイレ", arr_meet_here: "ここで待ち合わせ", arr_rate_prompt: "このルートで到着できましたか？", arr_rated_thanks: "評価ありがとうございます！", arr_spot_issue: "問題がありますか？", btn_yes: "はい", btn_issue: "問題あり", dp_boarding_time: "搭乗・予約時刻", arr_back_to_car: "車に戻る", arr_parking: "駐車場", arr_nearest_exit: "最寄り出口", arr_nearest_taxi: "最寄りタクシー", arr_clear_car: "駐車位置を削除", micro_moved: "移転", micro_closed: "閉店・閉鎖", micro_lift_broken: "EV故障", micro_wrong_floor: "階が違う", lbl_zone: "ゾーン:", hrs_open: "営業中", hrs_open_24h: "24時間営業", hrs_closed: "営業時間外", hrs_closes: "終了", hrs_opens: "開始", ac_recent: "最近", arr_walk_back: "戻る:", dp_where_start: "出発地はどちらですか？", dp_tap_where_standing: "マップ上で現在地をタップ", dp_tap_where_sub: "または上の出発地欄で近くの店舗を検索。", dp_pick_on_map: "マップで選択", wf_step_free_short: "バリアフリー", wf_arrived_chk: "到着 ✓", wf_issue_ph: "問題内容（例：施錠・EV停止・移転…）", btn_send: "送信", wf_report_step: "この区間を報告", wf_pitstop_lbl: "途中に立ち寄り先を追加", pc_report_issue: "問題を報告", pc_live_meet: "ライブ集合",
      dpq_open: "スマホで開く", dpq_scan_route: "ルートをスキャン", dpq_scan_pin: "場所をスキャン", dpq_foot: "スキャン・アプリ不要", dpq_pill: "スマホQR",
      dir_step_free: "バリアフリー", dir_suggested: "おすすめ", dir_steps_btn: "手順", dir_map_btn: "地図", dir_start_3d: "3Dナビを開始", dir_step_sg: "ステップ", dir_step_pl: "ステップ",
      set_largetext: "大きな文字", set_feedback: "フィードバック / 問題を報告",
      set_storage_title: "ストレージとキャッシュ", set_storage_calc: "計算中…",
      set_clr_tiles: "地図タイルを削除", set_clr_recents: "履歴を削除",
      set_offline_streets: "オフライン道路", set_free_ram: "メモリを解放",
      set_cached_venues: "キャッシュ済み施設", set_clr_unpinned: "未固定の施設を削除", set_low_mem: "省メモリ / データ節約",
      welcome_lead: "屋内ナビを開始:", welcome_near_me: "現在地", welcome_airport: "空港3D", welcome_hospital: "病院", welcome_mall: "モール",
      fl_lbl: "階", fl_b1: "B1", fl_ground: "1F/地上", fl_1: "2F", fl_2: "3F", fl_3: "4F", fl_other: "その他 …",
      spot_quick_ph: "ゲート・店舗・目印を追加 (例: Gate C14)...",
      unmapped_cta: "✨ 屋内マップ未登録 — AIで10秒作成",
      act_im_here: "現在地に設定", act_you_are_here: "現在地", act_dir_to_here: "ここへ案内", act_dir_from_here: "ここから案内",
      act_save: "保存", act_saved: "保存済",
      sh_tab_link: "リンク", sh_tab_embed: "コード", sh_tab_qr: "QRコード",
      sh_copy_prompt: "リンクをコピーして共有", sh_include_route: "ルート全体を含める",
      sh_offline_code: "オフラインコード", sh_embed_lbl: "Webページに埋め込む", sh_copy_embed: "HTMLをコピー",
      scan_manual_ph: "コードを入力/貼付 (例: GBLON-...)", scan_paste: "QR貼付", scan_nfc_short: "NFC",
      scan_haptics: "スキャン時に振動と音", scan_try_demo: "サンプルQRを試す",
      wf_walk_view: "歩行視点", wf_back_2d: "← 2Dマップへ", wf_full_3d: "⛶ 全画面3D",
      map_building_ai: "✨ AIで建物をマップ化",
      set_title: "設定", set_a11y: "アクセシビリティ", set_contrast: "ハイコントラスト",
      set_stepfree: "階段・段差を回避", set_owner_tools: "施設管理者ツールを表示",
      set_lang: "言語", set_units: "距離単位", set_units_auto: "自動（現在地）", set_units_metric: "メートル / キロ", set_units_imperial: "フィート / マイル",
      set_appearance: "外観", set_theme_auto: "自動", set_theme_light: "ライト", set_theme_dark: "ダーク",
      set_pin_fmt: "コード形式", set_offline_maps: "オフライン地図", set_offline_compass: "オフラインコンパス",
      set_area_dir: "施設ディレクトリ", set_terms: "利用規約と安全上の注意", set_privacy: "プライバシー ↗", btn_close: "閉じる"
    },
    ko: {
      btn_locations: "시설", btn_saved: "저장됨", btn_directions: "길찾기",
      btn_park: "주차", btn_car: "내 차", btn_map_builder: "지도 제작", btn_map_builder_ai: "지도 제작 (AI)",
      btn_directory: "장소", btn_fastest: "최단 경로", btn_lifts_only: "엘리베이터만", btn_search_tab: "검색",
      btn_resume: "재개", btn_snap_sign: "표지판 촬영", btn_search_outside: "외부 검색", btn_scope_here: "여기 한정",
      lbl_inside: "내부", ph_search_inside: "내부 검색…",
      cat_dining: "식당", cat_taxi: "택시", cat_pickup_exits: "승차장 / 출구", cat_toilet: "화장실", cat_pharmacy: "약국",
      cat_parking: "주차장", cat_lift: "엘리베이터", cat_cafe: "카페", cat_prayer: "기도실", cat_entrance: "출구", cat_aed: "AED", cat_only_suffix: "만",
      cat_accessible_toilet: "장애인 화장실", cat_taxi_pickup: "택시 승차장", cat_first_aid: "응급실", cat_security: "보안",
      arr_nearest_toilet: "가까운 화장실", arr_meet_here: "여기서 만나요", arr_rate_prompt: "이 경로가 도움이 되었나요?", arr_rated_thanks: "평가해 주셔서 감사합니다!", arr_spot_issue: "문제가 있나요?", btn_yes: "예", btn_issue: "문제", dp_boarding_time: "탑승 / 예약 시간", arr_back_to_car: "차량으로 돌아가기", arr_parking: "주차장", arr_nearest_exit: "가까운 출구", arr_nearest_taxi: "가까운 택시", arr_clear_car: "주차 위치 삭제", micro_moved: "이전됨", micro_closed: "휴무/폐점", micro_lift_broken: "엘리베이터 고장", micro_wrong_floor: "층수 오류", lbl_zone: "구역:", hrs_open: "영업 중", hrs_open_24h: "24시간 영업", hrs_closed: "영업 종료", hrs_closes: "마감", hrs_opens: "오픈", ac_recent: "최근", arr_walk_back: "돌아가기:", dp_where_start: "어디서 출발하시나요?", dp_tap_where_standing: "지도에서 현재 위치를 탭하세요", dp_tap_where_sub: "또는 위 출발지 칸에서 가까운 매장을 검색하세요.", dp_pick_on_map: "지도에서 선택", wf_step_free_short: "계단 없음", wf_arrived_chk: "도착 ✓", wf_issue_ph: "무슨 문제가 있나요? (잠김, 엘리베이터 고장…)", btn_send: "보내기", wf_report_step: "구간 신고", wf_pitstop_lbl: "경로 중 경유지 추가", pc_report_issue: "문제 신고", pc_live_meet: "실시간 만나기",
      dpq_open: "폰에서 열기", dpq_scan_route: "경로 스캔", dpq_scan_pin: "위치 스캔", dpq_foot: "스캔 · 앱 불필요", dpq_pill: "폰 QR",
      dir_step_free: "계단 없음", dir_suggested: "추천", dir_steps_btn: "단계", dir_map_btn: "지도", dir_start_3d: "3D 안내 시작", dir_step_sg: "단계", dir_step_pl: "단계",
      set_largetext: "큰 글씨", set_feedback: "의견 보내기 / 문제 신고",
      set_storage_title: "저장소 및 캐시 관리", set_storage_calc: "계산 중…",
      set_clr_tiles: "지도 타일 삭제", set_clr_recents: "최근 기록 삭제",
      set_offline_streets: "오프라인 도로", set_free_ram: "메모리 정리",
      set_cached_venues: "캐시된 장소", set_clr_unpinned: "고정 안 된 장소 삭제", set_low_mem: "메모리 / 데이터 절약",
      welcome_lead: "실내 길찾기:", welcome_near_me: "내 주변", welcome_airport: "공항 3D", welcome_hospital: "병원", welcome_mall: "쇼핑몰",
      fl_lbl: "층", fl_b1: "B1", fl_ground: "지상/1층", fl_1: "1층", fl_2: "2층", fl_3: "3층", fl_other: "기타 …",
      spot_quick_ph: "게이트·매장·장소명 추가 (예: Gate C14)...",
      unmapped_cta: "✨ 실내 지도 없음 — AI로 10초 만에 만들기",
      act_im_here: "여기 있어요", act_you_are_here: "현재 위치", act_dir_to_here: "여기로 길찾기", act_dir_from_here: "여기서 출발",
      act_save: "저장", act_saved: "저장됨",
      sh_tab_link: "링크", sh_tab_embed: "코드", sh_tab_qr: "QR 코드",
      sh_copy_prompt: "링크를 복사해 공유하세요", sh_include_route: "활성 경로 포함",
      sh_offline_code: "오프라인 IndoorStep 코드", sh_embed_lbl: "웹페이지에 지도 삽입", sh_copy_embed: "HTML 복사",
      scan_manual_ph: "코드 입력/붙여넣기 (예: GBLON-...)", scan_paste: "QR 붙여넣기", scan_nfc_short: "NFC",
      scan_haptics: "스캔 시 진동 및 알림음", scan_try_demo: "샘플 QR 스캔 체험",
      wf_walk_view: "보행 시점", wf_back_2d: "← 2D로 돌아가기", wf_full_3d: "⛶ 전체 3D",
      map_building_ai: "✨ 건물 지도 생성 (AI)",
      set_title: "설정", set_a11y: "접근성", set_contrast: "고대비 모드",
      set_stepfree: "계단 및 장애물 회피", set_owner_tools: "시설 관리자 도구 표시",
      set_lang: "언어", set_units: "거리 단위", set_units_auto: "자동 (위치 기준)", set_units_metric: "미터 / 킬로미터", set_units_imperial: "피트 / 마일",
      set_appearance: "테마", set_theme_auto: "자동", set_theme_light: "라이트", set_theme_dark: "다크",
      set_pin_fmt: "코드 형식", set_offline_maps: "오프라인 지도", set_offline_compass: "오프라인 나침반",
      set_area_dir: "시설 디렉토리", set_terms: "약관 및 안전 안내", set_privacy: "개인정보 및 라이선스 ↗", btn_close: "닫기"
    },
    zh: {
      btn_locations: "场馆", btn_saved: "已保存", btn_directions: "路线导航",
      btn_park: "停车", btn_car: "我的车", btn_map_builder: "地图编辑器", btn_map_builder_ai: "地图编辑器 (AI)",
      btn_directory: "地点", btn_fastest: "最快", btn_lifts_only: "仅直梯", btn_search_tab: "搜索",
      btn_resume: "继续", btn_snap_sign: "拍路牌", btn_search_outside: "搜室外", btn_scope_here: "限定本处",
      lbl_inside: "场内", ph_search_inside: "搜索场内…",
      cat_dining: "餐饮", cat_taxi: "打车", cat_pickup_exits: "上车点 / 出口", cat_toilet: "洗手间", cat_pharmacy: "药房",
      cat_parking: "停车场", cat_lift: "直梯", cat_cafe: "咖啡", cat_prayer: "祈祷室", cat_entrance: "出口", cat_aed: "AED", cat_only_suffix: "仅看",
      cat_accessible_toilet: "无障碍洗手间", cat_taxi_pickup: "打车点", cat_first_aid: "急救站", cat_security: "安保",
      arr_nearest_toilet: "最近洗手间", arr_meet_here: "在此会合", arr_rate_prompt: "此路线是否顺利到达？", arr_rated_thanks: "感谢您的反馈！", arr_spot_issue: "发现问题？", btn_yes: "是", btn_issue: "有问题", dp_boarding_time: "登机 / 预约时间", arr_back_to_car: "返回停车处", arr_parking: "停车场", arr_nearest_exit: "最近出口", arr_nearest_taxi: "最近出租车", arr_clear_car: "清除停车位置", micro_moved: "已搬迁", micro_closed: "已关闭", micro_lift_broken: "电梯故障", micro_wrong_floor: "楼层有误", lbl_zone: "区域:", hrs_open: "营业中", hrs_open_24h: "24小时开放", hrs_closed: "已关闭", hrs_closes: "闭店", hrs_opens: "开放", ac_recent: "最近", arr_walk_back: "返回", dp_where_start: "您从哪里出发？", dp_tap_where_standing: "在地图上点选您当前位置", dp_tap_where_sub: "或在上方起点栏搜索附近的店铺。", dp_pick_on_map: "地图点选", wf_step_free_short: "无障碍", wf_arrived_chk: "已到达 ✓", wf_issue_ph: "遇到什么问题？（门锁、电梯停运、已搬迁…）", btn_send: "发送", wf_report_step: "反馈此步", wf_pitstop_lbl: "沿途添加快捷经停", pc_report_issue: "反馈问题", pc_live_meet: "实时会合",
      dpq_open: "手机打开", dpq_scan_route: "扫码带走路线", dpq_scan_pin: "扫码定位", dpq_foot: "扫码 · 无需装App", dpq_pill: "手机二维码",
      dir_step_free: "无障碍", dir_suggested: "推荐", dir_steps_btn: "步骤", dir_map_btn: "地图", dir_start_3d: "开始 3D 导航", dir_step_sg: "步", dir_step_pl: "步",
      set_largetext: "大字体", set_feedback: "提交反馈 / 报告问题",
      set_storage_title: "存储与缓存管理", set_storage_calc: "计算中…",
      set_clr_tiles: "清除地图瓦片", set_clr_recents: "清除历史与轨迹",
      set_offline_streets: "离线街道", set_free_ram: "立即释放内存",
      set_cached_venues: "已缓存场馆", set_clr_unpinned: "清除未固定场馆", set_low_mem: "低内存 / 省流量",
      welcome_lead: "室内精准导航：", welcome_near_me: "附近", welcome_airport: "机场 3D", welcome_hospital: "医院", welcome_mall: "商场",
      fl_lbl: "楼层", fl_b1: "B1", fl_ground: "地面层", fl_1: "1层", fl_2: "2层", fl_3: "3层", fl_other: "其他 …",
      spot_quick_ph: "添加登机口、商铺或地标 (如 Gate C14)...",
      unmapped_cta: "✨ 暂无室内地图 — AI 10秒一键生成",
      act_im_here: "我在这里", act_you_are_here: "当前位置", act_dir_to_here: "导航到这里", act_dir_from_here: "从这里出发",
      act_save: "收藏", act_saved: "已收藏",
      sh_tab_link: "链接", sh_tab_embed: "代码", sh_tab_qr: "二维码",
      sh_copy_prompt: "复制链接即可分享位置", sh_include_route: "包含当前完整路线",
      sh_offline_code: "离线 IndoorStep 代码", sh_embed_lbl: "在网页中嵌入实时地图", sh_copy_embed: "复制嵌入 HTML",
      scan_manual_ph: "输入或粘贴代码 (如 GBLON-...)", scan_paste: "粘贴 QR", scan_nfc_short: "轻触 NFC",
      scan_haptics: "扫描时震动与提示音", scan_try_demo: "试用示例二维码扫描",
      wf_walk_view: "步行视角", wf_back_2d: "← 返回 2D 路线", wf_full_3d: "⛶ 全屏 3D",
      map_building_ai: "✨ AI 生成室内地图",
      set_title: "设置", set_a11y: "无障碍", set_contrast: "高对比度模式",
      set_stepfree: "避开楼梯与障碍", set_owner_tools: "显示场馆管理员工具",
      set_lang: "语言", set_units: "距离单位", set_units_auto: "自动（按位置）", set_units_metric: "米 / 公里", set_units_imperial: "英尺 / 英里",
      set_appearance: "外观", set_theme_auto: "自动", set_theme_light: "浅色", set_theme_dark: "深色",
      set_pin_fmt: "代码格式", set_offline_maps: "离线地图", set_offline_compass: "离线指南针",
      set_area_dir: "场馆目录", set_terms: "条款与安全提示", set_privacy: "隐私与许可 ↗", btn_close: "关闭"
    },
    "zh-TW": {
      btn_locations: "場館", btn_saved: "已儲存", btn_directions: "路線導航",
      btn_park: "停車", btn_car: "我的車", btn_map_builder: "地圖編輯器", btn_map_builder_ai: "地圖編輯器 (AI)",
      btn_directory: "地點", btn_fastest: "最快", btn_lifts_only: "僅電梯", btn_search_tab: "搜尋",
      btn_resume: "繼續", btn_snap_sign: "拍指標", btn_search_outside: "搜室外", btn_scope_here: "限定此處",
      lbl_inside: "場內", ph_search_inside: "搜尋場內…",
      cat_dining: "餐飲", cat_taxi: "計程車", cat_pickup_exits: "乘車處 / 出口", cat_toilet: "洗手間", cat_pharmacy: "藥局",
      cat_parking: "停車場", cat_lift: "電梯", cat_cafe: "咖啡", cat_prayer: "祈禱室", cat_entrance: "出口", cat_aed: "AED", cat_only_suffix: "僅看",
      cat_accessible_toilet: "無障礙洗手間", cat_taxi_pickup: "乘車處", cat_first_aid: "急救站", cat_security: "保全",
      arr_nearest_toilet: "最近洗手間", arr_meet_here: "在此會合", arr_rate_prompt: "此路線是否順利抵達？", arr_rated_thanks: "感謝您的回饋！", arr_spot_issue: "發現問題？", btn_yes: "是", btn_issue: "有問題", dp_boarding_time: "登機 / 預約時間", arr_back_to_car: "返回停車處", arr_parking: "停車場", arr_nearest_exit: "最近出口", arr_nearest_taxi: "最近計程車", arr_clear_car: "清除停車位置", micro_moved: "已搬遷", micro_closed: "已關閉", micro_lift_broken: "電梯故障", micro_wrong_floor: "樓層有誤", lbl_zone: "區域:", hrs_open: "營業中", hrs_open_24h: "24小時開放", hrs_closed: "已關閉", hrs_closes: "結束", hrs_opens: "開放", ac_recent: "最近", arr_walk_back: "返回", dp_where_start: "您從哪裡出發？", dp_tap_where_standing: "在地圖上點選您目前位置", dp_tap_where_sub: "或在上方起點欄搜尋附近的店家。", dp_pick_on_map: "地圖點選", wf_step_free_short: "無障礙", wf_arrived_chk: "已抵達 ✓", wf_issue_ph: "遇到什麼問題？（上鎖、電梯故障、已搬遷…）", btn_send: "傳送", wf_report_step: "回報此步", wf_pitstop_lbl: "沿途新增快捷經停", pc_report_issue: "回報問題", pc_live_meet: "即時會合",
      dpq_open: "手機開啟", dpq_scan_route: "掃碼帶走路線", dpq_scan_pin: "掃碼定位", dpq_foot: "掃碼 · 免裝App", dpq_pill: "手機QR",
      dir_step_free: "無障礙", dir_suggested: "推薦", dir_steps_btn: "步驟", dir_map_btn: "地圖", dir_start_3d: "開始 3D 導航", dir_step_sg: "步", dir_step_pl: "步",
      set_largetext: "大字體", set_feedback: "傳送回饋 / 回報問題",
      set_storage_title: "儲存與快取管理", set_storage_calc: "計算中…",
      set_clr_tiles: "清除地圖圖磚", set_clr_recents: "清除紀錄與軌跡",
      set_offline_streets: "離線街道", set_free_ram: "立即釋放記憶體",
      set_cached_venues: "已快取場館", set_clr_unpinned: "清除未釘選場館", set_low_mem: "低記憶體 / 省流量",
      welcome_lead: "室內精準導航：", welcome_near_me: "附近", welcome_airport: "機場 3D", welcome_hospital: "醫院", welcome_mall: "商場",
      fl_lbl: "樓層", fl_b1: "B1", fl_ground: "地面層", fl_1: "1樓", fl_2: "2樓", fl_3: "3樓", fl_other: "其他 …",
      spot_quick_ph: "新增登機門、店鋪或地標 (如 Gate C14)...",
      unmapped_cta: "✨ 尚無室內地圖 — AI 10秒快速建立",
      act_im_here: "我在這裡", act_you_are_here: "目前位置", act_dir_to_here: "導航到這裡", act_dir_from_here: "從這裡出發",
      act_save: "儲存", act_saved: "已儲存",
      sh_tab_link: "連結", sh_tab_embed: "代碼", sh_tab_qr: "QR 碼",
      sh_copy_prompt: "複製連結即可分享位置", sh_include_route: "包含目前完整路線",
      sh_offline_code: "離線 IndoorStep 代碼", sh_embed_lbl: "嵌入即時地圖至網頁", sh_copy_embed: "複製嵌入 HTML",
      scan_manual_ph: "輸入或貼上代碼 (如 GBLON-...)", scan_paste: "貼上 QR", scan_nfc_short: "感應 NFC",
      scan_haptics: "掃描時震動與提示音", scan_try_demo: "試用範例 QR 掃描",
      wf_walk_view: "步行視角", wf_back_2d: "← 返回 2D 路線", wf_full_3d: "⛶ 全螢幕 3D",
      map_building_ai: "✨ AI 建立室內地圖",
      set_title: "設定", set_a11y: "無障礙", set_contrast: "高對比模式",
      set_stepfree: "避開樓梯與障礙", set_owner_tools: "顯示場館管理工具",
      set_lang: "語言", set_units: "距離單位", set_units_auto: "自動（依位置）", set_units_metric: "公尺 / 公里", set_units_imperial: "英尺 / 英里",
      set_appearance: "外觀", set_theme_auto: "自動", set_theme_light: "淺色", set_theme_dark: "深色",
      set_pin_fmt: "代碼格式", set_offline_maps: "離線地圖", set_offline_compass: "離線指南針",
      set_area_dir: "場館目錄", set_terms: "條款與安全提示", set_privacy: "隱私與授權 ↗", btn_close: "關閉"
    },
    tr: {
      btn_locations: "Mekanlar", btn_saved: "Kayıtlı", btn_directions: "Yol Tarifi",
      btn_park: "Park", btn_car: "Aracım", btn_map_builder: "Harita Oluşturucu", btn_map_builder_ai: "Harita Oluşturucu (AI)",
      btn_directory: "Yerler", btn_fastest: "En Hızlı", btn_lifts_only: "Sadece Asansör", btn_search_tab: "Ara",
      btn_resume: "Devam Et", btn_snap_sign: "Tabela Çek", btn_search_outside: "Dışarıda Ara", btn_scope_here: "Burayla Sınırla",
      lbl_inside: "İçeride", ph_search_inside: "İçeride ara…",
      cat_dining: "Yeme İçme", cat_taxi: "Taksi", cat_pickup_exits: "Taksi / Çıkışlar", cat_toilet: "Tuvaletler", cat_pharmacy: "Eczane",
      cat_parking: "Otopark", cat_lift: "Asansörler", cat_cafe: "Kafeler", cat_prayer: "Mescit", cat_entrance: "Çıkışlar", cat_aed: "AED", cat_only_suffix: "sadece",
      cat_accessible_toilet: "Engelli WC", cat_taxi_pickup: "Taksi Durağı", cat_first_aid: "İlk Yardım", cat_security: "Güvenlik",
      arr_nearest_toilet: "En Yakın WC", arr_meet_here: "Burada Buluşalım", arr_rate_prompt: "Bu rota sizi ulaştırdı mı?", arr_rated_thanks: "Değerlendirmeniz için teşekkürler!", arr_spot_issue: "Sorun mu var?", btn_yes: "Evet", btn_issue: "Sorun", dp_boarding_time: "Uçuş / randevu saati", arr_back_to_car: "Araca Dön", arr_parking: "Otopark", arr_nearest_exit: "En Yakın Çıkış", arr_nearest_taxi: "En Yakın Taksi", arr_clear_car: "Kayıtlı Aracı Sil", micro_moved: "Taşındı", micro_closed: "Kapalı", micro_lift_broken: "Asansör arızalı", micro_wrong_floor: "Yanlış kat", lbl_zone: "Bölge:", hrs_open: "Açık", hrs_open_24h: "24 saat açık", hrs_closed: "Kapalı", hrs_closes: "Kapanış", hrs_opens: "Açılış", ac_recent: "Son", arr_walk_back: "Geri dön:", dp_where_start: "Nereden başlıyorsunuz?", dp_tap_where_standing: "Haritada bulunduğunuz yere dokunun", dp_tap_where_sub: "Veya yukarıda yakın bir mağaza arayın.", dp_pick_on_map: "Haritada seç", wf_step_free_short: "Merdivensiz", wf_arrived_chk: "Varıldı ✓", wf_issue_ph: "Sorun nedir? (kapı kilitli, asansör arızalı…)", btn_send: "Gönder", wf_report_step: "Adımı bildir", wf_pitstop_lbl: "Rota üzerinde hızlı durak ekle", pc_report_issue: "Sorun bildir", pc_live_meet: "Canlı Buluşma",
      dpq_open: "Telefonda aç", dpq_scan_route: "Rotayı tara", dpq_scan_pin: "Konumu tara", dpq_foot: "Tara · Uygulamasız", dpq_pill: "Telefon QR",
      dir_step_free: "Engelsiz", dir_suggested: "Önerilen", dir_steps_btn: "Adımlar", dir_map_btn: "Harita", dir_start_3d: "3D Navigasyonu Başlat", dir_step_sg: "adım", dir_step_pl: "adım",
      set_largetext: "Büyük yazı", set_feedback: "Geri Bildirim / Sorun Bildir",
      set_storage_title: "Depolama ve Önbellek", set_storage_calc: "Hesaplanıyor…",
      set_clr_tiles: "Harita Karolarını Temizle", set_clr_recents: "Geçmişi Temizle",
      set_offline_streets: "Çevrimdışı Sokaklar", set_free_ram: "Belleği Boşalt",
      set_cached_venues: "Önbellekli Mekanlar", set_clr_unpinned: "Sabitlenmemişleri Temizle", set_low_mem: "Düşük Bellek / Veri Tasarrufu",
      welcome_lead: "İç mekanda yolunu bul:", welcome_near_me: "Yakınımda", welcome_airport: "Havalimanı 3D", welcome_hospital: "Hastane", welcome_mall: "AVM",
      fl_lbl: "Kat", fl_b1: "B1", fl_ground: "Zemin", fl_1: "Kat 1", fl_2: "Kat 2", fl_3: "Kat 3", fl_other: "Diğer …",
      spot_quick_ph: "Kapı, mağaza veya yer ekle (örn. Gate C14)...",
      unmapped_cta: "✨ Henüz iç mekan haritası yok — 10 sn'de AI ile oluştur",
      act_im_here: "Buradayım", act_you_are_here: "Buradasınız", act_dir_to_here: "Buraya Tarif", act_dir_from_here: "Buradan Başla",
      act_save: "Kaydet", act_saved: "Kaydedildi",
      sh_tab_link: "Bağlantı", sh_tab_embed: "Kod", sh_tab_qr: "QR Kod",
      sh_copy_prompt: "Paylaşmak için bağlantıyı kopyalayın", sh_include_route: "Aktif rotayı dahil et",
      sh_offline_code: "Çevrimdışı IndoorStep Kodu", sh_embed_lbl: "Canlı haritayı web sitesine yerleştir", sh_copy_embed: "HTML Kopyala",
      scan_manual_ph: "Kod yazın/yapıştırın (örn. GBLON-...)", scan_paste: "QR Yapıştır", scan_nfc_short: "NFC",
      scan_haptics: "Taramada titreşim ve ses", scan_try_demo: "Örnek QR taramayı dene",
      wf_walk_view: "Yürüyüş", wf_back_2d: "← 2D'ye Dön", wf_full_3d: "⛶ Tam 3D",
      map_building_ai: "✨ Bina Haritala (AI)",
      set_title: "Ayarlar", set_a11y: "Erişilebilirlik", set_contrast: "Yüksek kontrast modu",
      set_stepfree: "Merdiven ve engellerden kaçın", set_owner_tools: "Mekan sahibi ve yönetici araçlarını göster",
      set_lang: "Dil", set_units: "Mesafe birimi", set_units_auto: "Otomatik (konuma göre)", set_units_metric: "Metre / Kilometre", set_units_imperial: "Fit / Mil",
      set_appearance: "Görünüm", set_theme_auto: "Oto", set_theme_light: "Açık", set_theme_dark: "Koyu",
      set_pin_fmt: "Kod biçimi", set_offline_maps: "Çevrimdışı Harita", set_offline_compass: "Çevrimdışı Pusula",
      set_area_dir: "Bina Rehberi", set_terms: "Koşullar ve Güvenlik", set_privacy: "Gizlilik ↗", btn_close: "Kapat"
    },
    id: {
      btn_locations: "Gedung", btn_saved: "Tersimpan", btn_directions: "Rute",
      btn_park: "Parkir", btn_car: "Mobil", btn_map_builder: "Buat Peta", btn_map_builder_ai: "Buat Peta (AI)",
      btn_directory: "Tempat", btn_fastest: "Tercepat", btn_lifts_only: "Lift saja", btn_search_tab: "Cari",
      btn_resume: "Lanjutkan", btn_snap_sign: "Foto Papan", btn_search_outside: "Cari di luar", btn_scope_here: "Fokus sini",
      lbl_inside: "Di dalam", ph_search_inside: "Cari di dalam…",
      cat_dining: "Kuliner", cat_taxi: "Jemputan", cat_pickup_exits: "Jemputan / Pintu", cat_toilet: "Toilet", cat_pharmacy: "Apotek",
      cat_parking: "Parkir", cat_lift: "Lift", cat_cafe: "Kafe", cat_prayer: "Mushola", cat_entrance: "Pintu Keluar", cat_aed: "AED", cat_only_suffix: "Saja",
      cat_accessible_toilet: "Toilet Disabilitas", cat_taxi_pickup: "Titik Jemput", cat_first_aid: "P3K", cat_security: "Keamanan",
      arr_nearest_toilet: "Toilet Terdekat", arr_meet_here: "Ketemuan di Sini", arr_rate_prompt: "Apakah rute ini membantu?", arr_rated_thanks: "Terima kasih atas penilaiannya!", arr_spot_issue: "Ada kendala?", btn_yes: "Ya", btn_issue: "Kendala", dp_boarding_time: "Waktu boarding / janji", arr_back_to_car: "Kembali ke Mobil", arr_parking: "Parkir", arr_nearest_exit: "Pintu Keluar Terdekat", arr_nearest_taxi: "Taksi Terdekat", arr_clear_car: "Hapus Lokasi Mobil", micro_moved: "Pindah", micro_closed: "Tutup", micro_lift_broken: "Lift rusak", micro_wrong_floor: "Lantai salah", lbl_zone: "Zona:", hrs_open: "Buka", hrs_open_24h: "Buka 24 jam", hrs_closed: "Tutup", hrs_closes: "Tutup", hrs_opens: "Buka", ac_recent: "Terakhir", arr_walk_back: "Kembali ke", dp_where_start: "Dari mana Anda mulai?", dp_tap_where_standing: "Ketuk posisi Anda di peta", dp_tap_where_sub: "Atau cari toko terdekat pada kolom Dari di atas.", dp_pick_on_map: "Pilih di Peta", wf_step_free_short: "Tanpa tangga", wf_arrived_chk: "Tiba ✓", wf_issue_ph: "Apa kendalanya? (pintu terkunci, lift rusak…)", btn_send: "Kirim", wf_report_step: "Laporkan langkah", wf_pitstop_lbl: "Tambah singgahan cepat di rute", pc_report_issue: "Laporkan masalah", pc_live_meet: "Ketemuan Live",
      dpq_open: "Buka di ponsel", dpq_scan_route: "Pindai rute", dpq_scan_pin: "Pindai pin", dpq_foot: "Pindai · Tanpa instal app", dpq_pill: "QR Ponsel",
      dir_step_free: "Bebas tangga", dir_suggested: "Disarankan", dir_steps_btn: "Langkah", dir_map_btn: "Peta", dir_start_3d: "Mulai Navigasi 3D", dir_step_sg: "langkah", dir_step_pl: "langkah",
      set_largetext: "Teks besar", set_feedback: "Kirim Masukan / Laporkan Masalah",
      set_storage_title: "Penyimpanan & Cache", set_storage_calc: "Menghitung…",
      set_clr_tiles: "Hapus Ubin Peta", set_clr_recents: "Hapus Riwayat",
      set_offline_streets: "Jalan Offline", set_free_ram: "Kosongkan Memori",
      set_cached_venues: "Lokasi Tersimpan", set_clr_unpinned: "Hapus Lokasi Tak Disematkan", set_low_mem: "Hemat Memori / Data",
      welcome_lead: "Jelajahi dalam ruangan:", welcome_near_me: "Terdekat", welcome_airport: "Bandara 3D", welcome_hospital: "Rumah Sakit", welcome_mall: "Mal",
      fl_lbl: "Lantai", fl_b1: "B1", fl_ground: "Dasar", fl_1: "Lt 1", fl_2: "Lt 2", fl_3: "Lt 3", fl_other: "Lainnya …",
      spot_quick_ph: "Tambah toko, lobi, atau patokan (mis. Lobby Forum)...",
      unmapped_cta: "✨ Belum ada peta indoor — Buat otomatis dalam 10 dtk (AI)",
      act_im_here: "Saya di Sini", act_you_are_here: "Anda di Sini", act_dir_to_here: "Rute ke Sini", act_dir_from_here: "Mulai dari Sini",
      act_save: "Simpan", act_saved: "Tersimpan",
      sh_tab_link: "Tautan", sh_tab_embed: "Sematkan", sh_tab_qr: "Kode QR",
      sh_copy_prompt: "Salin tautan untuk berbagi lokasi", sh_include_route: "Sertakan rute aktif (Asal → Tujuan)",
      sh_offline_code: "Kode IndoorStep Offline", sh_embed_lbl: "Sematkan peta interaktif di situs web", sh_copy_embed: "Salin HTML",
      scan_manual_ph: "Ketik atau tempel kode (mis. IDBEK-...)", scan_paste: "Tempel QR", scan_nfc_short: "NFC",
      scan_haptics: "Getar & bunyi saat memindai", scan_try_demo: "Coba contoh pindai QR",
      wf_walk_view: "Sudut Jalan", wf_back_2d: "← Kembali ke Peta 2D", wf_full_3d: "⛶ 3D Penuh",
      map_building_ai: "✨ Petakan Gedung (AI)",
      set_title: "Pengaturan", set_a11y: "Aksesibilitas", set_contrast: "Mode kontras tinggi",
      set_stepfree: "Hindari tangga & eskalator (Lift saja)", set_owner_tools: "Tampilkan alat pengelola lokasi",
      set_lang: "Bahasa", set_units: "Satuan jarak", set_units_auto: "Otomatis (sesuai lokasi)", set_units_metric: "Meter / Kilometer", set_units_imperial: "Kaki / Mil",
      set_appearance: "Tampilan", set_theme_auto: "Otomatis", set_theme_light: "Terang", set_theme_dark: "Gelap",
      set_pin_fmt: "Format kode", set_offline_maps: "Peta Offline", set_offline_compass: "Kompas Offline",
      set_area_dir: "Direktori Lokasi", set_terms: "Ketentuan & Keselamatan", set_privacy: "Privasi & Lisensi ↗", btn_close: "Tutup"
    }
  };
  Object.keys(EXTRA_STRINGS).forEach(function (lang) {
    if (STRINGS[lang]) Object.assign(STRINGS[lang], EXTRA_STRINGS[lang]);
  });

  // Round 5 Full Localization: Step-free checkbox, Floor-Leg cards, Car Saver modal & 3D Navigation HUD (all 12 languages)
  const ROUND5_I18N = {
    en: {
      btn_stepfree_chk: "Avoid stairs", btn_stepfree_hint: "Lifts & ramps only", btn_stepfree_nolift: "No lift mapped",
      leg_via_lift: "Lift", leg_via_esc: "Esc", leg_via_ramp: "Ramp", leg_via_stairs: "Stairs", leg_outdoors: "Outdoors", leg_start: "Start", leg_dest: "Dest", leg_view: "View",
      car_title: "Remember My Car", car_bay_lbl: "Bay, Deck or Pillar Note (optional)", car_photo_btn: "Add Pillar Photo", car_photo_hint: "Stored only on your phone · auto-clears in 24h",
      car_save_btn: "Save Car Spot", car_walk_now: "Walk Back", car_walk_pay: "Via Pay Station", car_clear_btn: "Clear",
      wf_lost_btn: "Lost?", wf_snap_sign: "Snap Sign", wf_prev_step: "Prev", wf_next_step: "Next Step →", wf_mark_arrived: "Mark Arrived", wf_done: "Done",
      wf_ra_title: "Lost? Tap a nearby spot", wf_ra_near_lbl: "Tap a nearby landmark you can see (no camera needed):", wf_ra_cam_lbl: "Or orient with camera (instant · never saved):", wf_report_btn: "Report",
      dir_edit_btn: "Edit", dir_map_btn: "Map", dir_steps_btn: "Steps",
      wf_all_steps: "All {n} steps & options", wf_route_opts: "Route options", wf_show: "Show", wf_hide: "Hide", wf_step_lbl: "STEP", wf_of_lbl: "OF", wf_recenter: "Recenter", wf_lifts_only: "♿ Avoid stairs",
      wf_orbit_zoom_hint: "↔ Drag to orbit · Pinch/scroll to zoom", wf_fps_hint: "↔ Drag to look · Pinch/scroll to zoom",
      set_autoclean: "Auto-clean >30d", set_tile_cap: "Tile cap", set_factory_reset: "Factory Reset All Data",
      set_factory_reset_sub: "Deletes Saved Favourites, preferences, IndexedDB & reloads", set_reset_btn: "Reset All Data"
    },
    ar: {
      btn_stepfree_chk: "مسار بلا سلالم", btn_stepfree_hint: "مصاعد ومنحدرات فقط", btn_stepfree_nolift: "لا يوجد مصعد مسجل",
      leg_via_lift: "مصعد", leg_via_esc: "سلم متحرك", leg_via_ramp: "منحدر", leg_via_stairs: "درج", leg_outdoors: "خارجي", leg_start: "البداية", leg_dest: "الوجهة", leg_view: "عرض",
      car_title: "تذكّر موقع سيارتي", car_bay_lbl: "ملاحظة الموقف أو الطابق أو العمود (اختياري)", car_photo_btn: "إضافة صورة للعمود", car_photo_hint: "تُحفظ على هاتفك فقط · تُمسح تلقائياً خلال 24 ساعة",
      car_save_btn: "حفظ موقع السيارة", car_walk_now: "العودة مشياً", car_walk_pay: "عبر جهاز الدفع", car_clear_btn: "مسح",
      wf_lost_btn: "ضائع؟", wf_snap_sign: "صوّر اللوحة", wf_prev_step: "السابق", wf_next_step: "الخطوة التالية ←", wf_mark_arrived: "تأكيد الوصول", wf_done: "تم",
      wf_ra_title: "ضائع؟ اختر مكاناً قريباً", wf_ra_near_lbl: "اضغط على معلم قريب تراه أمامك (بدون كاميرا):", wf_ra_cam_lbl: "أو حدّد موقعك بالكاميرا (فوري · لا يُحفظ):", wf_report_btn: "إبلاغ",
      dir_edit_btn: "تعديل", dir_map_btn: "الخريطة", dir_steps_btn: "الخطوات",
      wf_all_steps: "كل {n} خطوات والخيارات", wf_route_opts: "خيارات المسار", wf_show: "عرض", wf_hide: "إخفاء", wf_step_lbl: "الخطوة", wf_of_lbl: "من", wf_recenter: "توسيط", wf_lifts_only: "♿ بلا سلالم",
      wf_orbit_zoom_hint: "↔ اسحب لتدوير \u20663D\u2069 · قرّب أو مرّر للتكبير", wf_fps_hint: "↔ اسحب للنظر حولك · قرّب أو مرّر للتكبير",
      set_autoclean: "تنظيف تلقائي >30 يوماً", set_tile_cap: "حد الخرائط", set_factory_reset: "إعادة ضبط المصنع",
      set_factory_reset_sub: "يمسح الأماكن المحفوظة والتفضيلات وبيانات التخزين ويعيد التحميل", set_reset_btn: "مسح جميع البيانات"
    },
    es: {
      btn_stepfree_chk: "Acceso sin escaleras", btn_stepfree_hint: "Solo ascensores y rampas", btn_stepfree_nolift: "Sin ascensor",
      leg_via_lift: "Ascensor", leg_via_esc: "Esc.", leg_via_ramp: "Rampa", leg_via_stairs: "Escaleras", leg_outdoors: "Exterior", leg_start: "Inicio", leg_dest: "Destino", leg_view: "Ver",
      car_title: "Recordar mi coche", car_bay_lbl: "Plaza, planta o columna (opcional)", car_photo_btn: "Añadir foto", car_photo_hint: "Solo en tu móvil · se borra en 24h",
      car_save_btn: "Guardar ubicación", car_walk_now: "Volver caminando", car_walk_pay: "Pasar por cajero", car_clear_btn: "Borrar",
      wf_lost_btn: "¿Perdido?", wf_snap_sign: "Foto cartel", wf_prev_step: "Anterior", wf_next_step: "Siguiente →", wf_mark_arrived: "Llegué", wf_done: "Listo",
      wf_all_steps: "Ver {n} pasos y opciones", wf_route_opts: "Opciones de ruta", wf_show: "Ver", wf_hide: "Ocultar", wf_step_lbl: "PASO", wf_of_lbl: "DE", wf_recenter: "Centrar", wf_lifts_only: "♿ Sin escaleras",
      wf_orbit_zoom_hint: "↔ Arrastra para girar · Pellizca para zoom", wf_fps_hint: "↔ Arrastra para mirar · Pellizca para zoom",
      set_autoclean: "Autolimpiar >30d", set_tile_cap: "Límite mapas", set_factory_reset: "Restablecer todos los datos",
      set_factory_reset_sub: "Elimina favoritos, ajustes y caché local", set_reset_btn: "Restablecer datos"
    },
    fr: {
      btn_stepfree_chk: "Accès sans marches", btn_stepfree_hint: "Ascenseurs et rampes", btn_stepfree_nolift: "Aucun ascenseur",
      leg_via_lift: "Asc.", leg_via_esc: "Esc.", leg_via_ramp: "Rampe", leg_via_stairs: "Escaliers", leg_outdoors: "Extérieur", leg_start: "Départ", leg_dest: "Arrivée", leg_view: "Voir",
      car_title: "Mémoriser ma voiture", car_bay_lbl: "Place, niveau ou pilier (optionnel)", car_photo_btn: "Ajouter photo", car_photo_hint: "Stockée sur votre mobile · effacée sous 24h",
      car_save_btn: "Enregistrer la place", car_walk_now: "Revenir à pied", car_walk_pay: "Via caisse", car_clear_btn: "Effacer",
      wf_lost_btn: "Perdu ?", wf_snap_sign: "Photo panneau", wf_prev_step: "Préc.", wf_next_step: "Suivant →", wf_mark_arrived: "Arrivé", wf_done: "Terminé",
      wf_all_steps: "Toutes les {n} étapes", wf_route_opts: "Options", wf_show: "Afficher", wf_hide: "Masquer", wf_step_lbl: "ÉTAPE", wf_of_lbl: "SUR", wf_recenter: "Recentrer", wf_lifts_only: "♿ Sans marches",
      wf_orbit_zoom_hint: "↔ Glisser pour pivoter · Pincer pour zoomer", wf_fps_hint: "↔ Glisser pour regarder · Pincer pour zoomer",
      set_autoclean: "Nettoyage >30j", set_tile_cap: "Limite tuiles", set_factory_reset: "Réinitialiser toutes les données",
      set_factory_reset_sub: "Efface favoris, préférences et cache local", set_reset_btn: "Tout réinitialiser"
    },
    de: {
      btn_stepfree_chk: "Barrierefreier Weg", btn_stepfree_hint: "Nur Aufzüge & Rampen", btn_stepfree_nolift: "Kein Aufzug",
      leg_via_lift: "Aufzug", leg_via_esc: "Rolltreppe", leg_via_ramp: "Rampe", leg_via_stairs: "Treppe", leg_outdoors: "Außen", leg_start: "Start", leg_dest: "Ziel", leg_view: "Ansehen",
      car_title: "Auto merken", car_bay_lbl: "Parkplatz, Deck oder Pfeiler (optional)", car_photo_btn: "Pfeiler-Foto", car_photo_hint: "Nur auf deinem Handy · löscht nach 24h",
      car_save_btn: "Parkplatz speichern", car_walk_now: "Zurückgehen", car_walk_pay: "Über Kassenautomat", car_clear_btn: "Löschen",
      wf_lost_btn: "Verlaufen?", wf_snap_sign: "Schild foto", wf_prev_step: "Zurück", wf_next_step: "Weiter →", wf_mark_arrived: "Angekommen", wf_done: "Fertig",
      wf_all_steps: "Alle {n} Schritte & Optionen", wf_route_opts: "Routenoptionen", wf_show: "Zeigen", wf_hide: "Ausblenden", wf_step_lbl: "SCHRITT", wf_of_lbl: "VON", wf_recenter: "Zentrieren", wf_lifts_only: "♿ Barrierefrei",
      wf_orbit_zoom_hint: "↔ Ziehen zum Drehen · Zoomen mit Geste", wf_fps_hint: "↔ Ziehen zum Umsehen · Zoomen mit Geste",
      set_autoclean: "Auto-Löschen >30T", set_tile_cap: "Karten-Limit", set_factory_reset: "Alle Daten zurücksetzen",
      set_factory_reset_sub: "Löscht Favoriten, Einstellungen & lokalen Cache", set_reset_btn: "Alle Daten löschen"
    },
    pt: {
      btn_stepfree_chk: "Acesso sem escadas", btn_stepfree_hint: "Apenas elevadores e rampas", btn_stepfree_nolift: "Sem elevador",
      leg_via_lift: "Elev.", leg_via_esc: "Esc.", leg_via_ramp: "Rampa", leg_via_stairs: "Escadas", leg_outdoors: "Exterior", leg_start: "Início", leg_dest: "Destino", leg_view: "Ver",
      car_title: "Lembrar meu carro", car_bay_lbl: "Vaga, andar ou pilar (opcional)", car_photo_btn: "Foto do pilar", car_photo_hint: "Salva só no celular · apaga em 24h",
      car_save_btn: "Salvar vaga", car_walk_now: "Voltar a pé", car_walk_pay: "Passar no caixa", car_clear_btn: "Limpar",
      wf_lost_btn: "Perdido?", wf_snap_sign: "Foto placa", wf_prev_step: "Anterior", wf_next_step: "Próximo →", wf_mark_arrived: "Cheguei", wf_done: "Concluir",
      wf_all_steps: "Ver {n} passos e opções", wf_route_opts: "Opções", wf_show: "Ver", wf_hide: "Ocultar", wf_step_lbl: "PASSO", wf_of_lbl: "DE", wf_recenter: "Centralizar", wf_lifts_only: "♿ Sem escadas",
      wf_orbit_zoom_hint: "↔ Arraste para girar · Pinça para zoom", wf_fps_hint: "↔ Arraste para olhar · Pinça para zoom",
      set_autoclean: "Limpeza >30d", set_tile_cap: "Limite mapas", set_factory_reset: "Redefinir todos os dados",
      set_factory_reset_sub: "Apaga favoritos, preferências e cache local", set_reset_btn: "Redefinir dados"
    },
    it: {
      btn_stepfree_chk: "Accesso senza scale", btn_stepfree_hint: "Solo ascensori e rampe", btn_stepfree_nolift: "Nessun ascensore",
      leg_via_lift: "Asc.", leg_via_esc: "Sc. mobile", leg_via_ramp: "Rampa", leg_via_stairs: "Scale", leg_outdoors: "Esterno", leg_start: "Partenza", leg_dest: "Arrivo", leg_view: "Vedi",
      car_title: "Ricorda la mia auto", car_bay_lbl: "Posto, piano o pilastro (opzionale)", car_photo_btn: "Foto pilastro", car_photo_hint: "Salvata solo sul telefono · scade in 24h",
      car_save_btn: "Salva parcheggio", car_walk_now: "Torna a piedi", car_walk_pay: "Via cassa", car_clear_btn: "Cancella",
      wf_lost_btn: "Perso?", wf_snap_sign: "Foto cartello", wf_prev_step: "Prec.", wf_next_step: "Avanti →", wf_mark_arrived: "Arrivato", wf_done: "Fatto",
      wf_all_steps: "Tutti i {n} passi e opzioni", wf_route_opts: "Opzioni", wf_show: "Mostra", wf_hide: "Nascondi", wf_step_lbl: "PASSO", wf_of_lbl: "DI", wf_recenter: "Ricentra", wf_lifts_only: "♿ Senza scale",
      wf_orbit_zoom_hint: "↔ Trascina per ruotare · Pizzica per zoom", wf_fps_hint: "↔ Trascina per guardare · Pizzica per zoom",
      set_autoclean: "Pulizia >30g", set_tile_cap: "Limite mappe", set_factory_reset: "Ripristina tutti i dati",
      set_factory_reset_sub: "Elimina preferiti, impostazioni e cache locale", set_reset_btn: "Ripristina dati"
    },
    ja: {
      btn_stepfree_chk: "バリアフリー経路", btn_stepfree_hint: "エレベーター・スロープ優先", btn_stepfree_nolift: "エレベーターなし",
      leg_via_lift: "EV", leg_via_esc: "エスカレーター", leg_via_ramp: "スロープ", leg_via_stairs: "階段", leg_outdoors: "屋外", leg_start: "出発", leg_dest: "到着", leg_view: "表示",
      car_title: "駐車位置を保存", car_bay_lbl: "区画・階・柱番号（任意）", car_photo_btn: "柱の写真を撮る", car_photo_hint: "端末内のみ保存・24時間で自動削除",
      car_save_btn: "駐車位置を保存", car_walk_now: "車へ戻る", car_walk_pay: "精算機経由", car_clear_btn: "削除",
      wf_lost_btn: "迷った？", wf_snap_sign: "看板を撮影", wf_prev_step: "前へ", wf_next_step: "次のステップ →", wf_mark_arrived: "到着", wf_done: "完了",
      wf_all_steps: "全{n}ステップと設定", wf_route_opts: "ルート設定", wf_step_lbl: "ステップ", wf_of_lbl: "/", wf_recenter: "中央へ", wf_lifts_only: "♿ バリアフリー",
      wf_orbit_zoom_hint: "↔ ドラッグで回転 · ピンチで拡大", wf_fps_hint: "↔ ドラッグで見回す · ピンチで拡大",
      set_autoclean: "30日自動削除", set_tile_cap: "地図上限", set_factory_reset: "全データを初期化",
      set_factory_reset_sub: "保存地点・設定・キャッシュを全削除して再読込", set_reset_btn: "全データ削除"
    },
    ko: {
      btn_stepfree_chk: "계단 없는 경로", btn_stepfree_hint: "엘리베이터·경사로만", btn_stepfree_nolift: "엘리베이터 없음",
      leg_via_lift: "EV", leg_via_esc: "에스컬레이터", leg_via_ramp: "경사로", leg_via_stairs: "계단", leg_outdoors: "야외", leg_start: "출발", leg_dest: "도착", leg_view: "보기",
      car_title: "내 차 위치 저장", car_bay_lbl: "구역·층·기둥 메모 (선택)", car_photo_btn: "기둥 사진 추가", car_photo_hint: "휴대폰에만 저장 · 24시간 후 자동 삭제",
      car_save_btn: "주차 위치 저장", car_walk_now: "차로 돌아가기", car_walk_pay: "정산기 경유", car_clear_btn: "삭제",
      wf_lost_btn: "길 잃음?", wf_snap_sign: "표지판 촬영", wf_prev_step: "이전", wf_next_step: "다음 단계 →", wf_mark_arrived: "도착 확인", wf_done: "완료",
      wf_all_steps: "전체 {n}단계 및 옵션", wf_route_opts: "경로 옵션", wf_step_lbl: "단계", wf_of_lbl: "/", wf_recenter: "중심", wf_lifts_only: "♿ 계단 없음",
      wf_orbit_zoom_hint: "↔ 드래그로 회전 · 핀치로 확대", wf_fps_hint: "↔ 드래그로 둘러보기 · 핀치로 확대",
      set_autoclean: "30일 자동정리", set_tile_cap: "타일 한도", set_factory_reset: "모든 데이터 초기화",
      set_factory_reset_sub: "즐겨찾기·설정·캐시를 삭제하고 새로고침", set_reset_btn: "전체 초기화"
    },
    zh: {
      btn_stepfree_chk: "无障碍路线", btn_stepfree_hint: "仅使用电梯和坡道", btn_stepfree_nolift: "未标注电梯",
      leg_via_lift: "电梯", leg_via_esc: "扶梯", leg_via_ramp: "坡道", leg_via_stairs: "楼梯", leg_outdoors: "室外", leg_start: "起点", leg_dest: "终点", leg_view: "查看",
      car_title: "记住停车位置", car_bay_lbl: "车位、楼层或立柱备注（可选）", car_photo_btn: "拍立柱照片", car_photo_hint: "仅保存在本机 · 24小时自动清除",
      car_save_btn: "保存车位", car_walk_now: "步行取车", car_walk_pay: "途经缴费机", car_clear_btn: "清除",
      wf_lost_btn: "迷路了？", wf_snap_sign: "拍路牌", wf_prev_step: "上一步", wf_next_step: "下一步 →", wf_mark_arrived: "已到达", wf_done: "完成",
      wf_all_steps: "全部 {n} 步与选项", wf_route_opts: "路线选项", wf_step_lbl: "第", wf_of_lbl: "步 / 共", wf_recenter: "回中心", wf_lifts_only: "♿ 无障碍",
      wf_orbit_zoom_hint: "↔ 拖动旋转3D · 双指缩放", wf_fps_hint: "↔ 拖动环视 · 双指缩放",
      set_autoclean: "30天自动清理", set_tile_cap: "图砖上限", set_factory_reset: "恢复出厂设置",
      set_factory_reset_sub: "清除收藏、设置与本地缓存并重新加载", set_reset_btn: "重置全部数据"
    },
    "zh-TW": {
      btn_stepfree_chk: "無障礙路線", btn_stepfree_hint: "僅使用電梯與坡道", btn_stepfree_nolift: "未標註電梯",
      leg_via_lift: "電梯", leg_via_esc: "手扶梯", leg_via_ramp: "坡道", leg_via_stairs: "樓梯", leg_outdoors: "室外", leg_start: "起點", leg_dest: "終點", leg_view: "檢視",
      car_title: "記住停車位置", car_bay_lbl: "車位、樓層或柱號備註（選填）", car_photo_btn: "拍柱號照片", car_photo_hint: "僅存於本機 · 24小時自動清除",
      car_save_btn: "儲存車位", car_walk_now: "步行取車", car_walk_pay: "經繳費機", car_clear_btn: "清除",
      wf_lost_btn: "迷路了？", wf_snap_sign: "拍指標", wf_prev_step: "上一步", wf_next_step: "下一步 →", wf_mark_arrived: "已抵達", wf_done: "完成",
      wf_all_steps: "全部 {n} 步與選項", wf_route_opts: "路線選項", wf_step_lbl: "第", wf_of_lbl: "步 / 共", wf_recenter: "置中", wf_lifts_only: "♿ 無障礙",
      wf_orbit_zoom_hint: "↔ 拖曳旋轉3D · 雙指縮放", wf_fps_hint: "↔ 拖曳環視 · 雙指縮放",
      set_autoclean: "30天自動清理", set_tile_cap: "圖磚上限", set_factory_reset: "重設所有資料",
      set_factory_reset_sub: "清除收藏、設定與本機快取並重新載入", set_reset_btn: "重設全部資料"
    },
    tr: {
      btn_stepfree_chk: "Engelsiz erişim", btn_stepfree_hint: "Sadece asansör ve rampa", btn_stepfree_nolift: "Asansör yok",
      leg_via_lift: "Asansör", leg_via_esc: "Y. Merdiven", leg_via_ramp: "Rampa", leg_via_stairs: "Merdiven", leg_outdoors: "Dış mekan", leg_start: "Başlangıç", leg_dest: "Hedef", leg_view: "Gör",
      car_title: "Aracımı Hatırla", car_bay_lbl: "Park yeri, kat veya kolon notu (isteğe bağlı)", car_photo_btn: "Kolon Fotoğrafı", car_photo_hint: "Yalnızca telefonunuzda · 24 saatte silinir",
      car_save_btn: "Park Yerini Kaydet", car_walk_now: "Araca Yürü", car_walk_pay: "Ödeme Noktasından", car_clear_btn: "Temizle",
      wf_lost_btn: "Kayboldum?", wf_snap_sign: "Tabela Çek", wf_prev_step: "Önceki", wf_next_step: "Sonraki Adım →", wf_mark_arrived: "Vardım", wf_done: "Bitti",
      wf_all_steps: "Tüm {n} adım ve seçenekler", wf_route_opts: "Rota seçenekleri", wf_step_lbl: "ADIM", wf_of_lbl: "/", wf_recenter: "Ortala", wf_lifts_only: "♿ Engelsiz",
      wf_orbit_zoom_hint: "↔ Döndürmek için sürükle · Yakınlaştır", wf_fps_hint: "↔ Bakmak için sürükle · Yakınlaştır",
      set_autoclean: "Oto temizle >30g", set_tile_cap: "Harita limiti", set_factory_reset: "Tüm Verileri Sıfırla",
      set_factory_reset_sub: "Favorileri, ayarları ve önbelleği silip yeniler", set_reset_btn: "Tüm Verileri Sıfırla"
    },
    id: {
      btn_stepfree_chk: "Akses bebas tangga", btn_stepfree_hint: "Lift & jalur landai saja", btn_stepfree_nolift: "Lift belum dipetakan",
      leg_via_lift: "Lift", leg_via_esc: "Eskalator", leg_via_ramp: "Ram", leg_via_stairs: "Tangga", leg_outdoors: "Luar ruangan", leg_start: "Mulai", leg_dest: "Tujuan", leg_view: "Lihat",
      car_title: "Ingat Posisi Mobil", car_bay_lbl: "Catatan blok, lantai, atau pilar (opsional)", car_photo_btn: "Foto Pilar Parkir", car_photo_hint: "Disimpan di ponsel Anda saja · otomatis hapus 24 jam",
      car_save_btn: "Simpan Parkir", car_walk_now: "Jalan ke Mobil", car_walk_pay: "Via Mesin Parkir", car_clear_btn: "Hapus",
      wf_lost_btn: "Tersesat?", wf_snap_sign: "Foto Papan", wf_prev_step: "Sblm", wf_next_step: "Langkah Berikutnya →", wf_mark_arrived: "Sudah Tiba", wf_done: "Selesai",
      wf_all_steps: "Semua {n} langkah & opsi", wf_route_opts: "Opsi rute", wf_step_lbl: "LANGKAH", wf_of_lbl: "DARI", wf_recenter: "Pusatkan", wf_lifts_only: "♿ Bebas tangga",
      wf_orbit_zoom_hint: "↔ Geser untuk putar 3D · Cubit/gulir untuk zoom", wf_fps_hint: "↔ Geser untuk lihat sekitar · Cubit/gulir untuk zoom",
      set_autoclean: "Bersih otomatis >30h", set_tile_cap: "Batas ubin", set_factory_reset: "Reset Semua Data",
      set_factory_reset_sub: "Menghapus favorit, pengaturan & cache lokal lalu memuat ulang", set_reset_btn: "Reset Semua Data"
    }
  };
  Object.keys(ROUND5_I18N).forEach(function (lang) {
    if (STRINGS[lang]) Object.assign(STRINGS[lang], ROUND5_I18N[lang]);
  });

  // Round 6 Live Navigation HUD & Near-Place Localization (all 14 supported locales; en-US inherits en)
  const ROUND6_HUD_I18N = {
    en: {
      wf_back: "Back", wf_step_free_short: "Step-free", wf_then: "Then",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Exit",
      lbl_near_prefix: "Near {place}"
    },
    ar: {
      wf_back: "رجوع", wf_step_free_short: "بلا سلالم", wf_then: "ثم",
      wf_mode_2d: "2D", wf_mode_pov: "تتبع", wf_mode_3d: "3D", wf_exit: "إنهاء",
      lbl_near_prefix: "قرب {place}"
    },
    es: {
      wf_back: "Atrás", wf_step_free_short: "Sin escaleras", wf_then: "Luego",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Salir",
      lbl_near_prefix: "Cerca de {place}"
    },
    fr: {
      wf_back: "Retour", wf_step_free_short: "Sans marches", wf_then: "Puis",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Quitter",
      lbl_near_prefix: "Près de {place}"
    },
    de: {
      wf_back: "Zurück", wf_step_free_short: "Barrierefrei", wf_then: "Dann",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Beenden",
      lbl_near_prefix: "Nahe {place}"
    },
    pt: {
      wf_back: "Voltar", wf_step_free_short: "Sem escadas", wf_then: "Depois",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Sair",
      lbl_near_prefix: "Perto de {place}"
    },
    it: {
      wf_back: "Indietro", wf_step_free_short: "Senza scale", wf_then: "Poi",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Esci",
      lbl_near_prefix: "Vicino a {place}"
    },
    ja: {
      wf_back: "戻る", wf_step_free_short: "バリアフリー", wf_then: "次",
      wf_mode_2d: "2D", wf_mode_pov: "視点", wf_mode_3d: "3D", wf_exit: "終了",
      lbl_near_prefix: "{place}付近"
    },
    ko: {
      wf_back: "뒤로", wf_step_free_short: "계단 없음", wf_then: "다음",
      wf_mode_2d: "2D", wf_mode_pov: "시점", wf_mode_3d: "3D", wf_exit: "종료",
      lbl_near_prefix: "{place} 근처"
    },
    zh: {
      wf_back: "返回", wf_step_free_short: "无障碍", wf_then: "随后",
      wf_mode_2d: "2D", wf_mode_pov: "视角", wf_mode_3d: "3D", wf_exit: "退出",
      lbl_near_prefix: "{place}附近"
    },
    "zh-TW": {
      wf_back: "返回", wf_step_free_short: "無障礙", wf_then: "接著",
      wf_mode_2d: "2D", wf_mode_pov: "視角", wf_mode_3d: "3D", wf_exit: "結束",
      lbl_near_prefix: "{place}附近"
    },
    tr: {
      wf_back: "Geri", wf_step_free_short: "Engelsiz", wf_then: "Sonra",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Çıkış",
      lbl_near_prefix: "{place} yakını"
    },
    id: {
      wf_back: "Kembali", wf_step_free_short: "Bebas tangga", wf_then: "Lalu",
      wf_mode_2d: "2D", wf_mode_pov: "POV", wf_mode_3d: "3D", wf_exit: "Keluar",
      lbl_near_prefix: "Dekat {place}"
    }
  };
  Object.keys(ROUND6_HUD_I18N).forEach(function (lang) {
    if (STRINGS[lang]) Object.assign(STRINGS[lang], ROUND6_HUD_I18N[lang]);
  });

  // Step-free status and the No-GPS notice
  const SAFETY_I18N = {
    "en": { dir_sf_unconf: "Step-free unconfirmed", dir_sf_unconf_msg: "Step-free access is not confirmed for all of this route. Check signs or ask staff.", wf_nogps_ttl: "No-GPS Indoor Mode:", wf_nogps_msg: "GPS pauses inside buildings, so follow nearby landmarks, point your phone ahead and tap Next as you walk.", wf_got_it: "Got it" },
    "es": { dir_sf_unconf: "Acceso sin escaleras sin confirmar", dir_sf_unconf_msg: "El acceso sin escaleras no está confirmado en toda la ruta. Consulta las señales o pregunta al personal.", wf_nogps_ttl: "Modo interior sin GPS:", wf_nogps_msg: "El GPS se detiene dentro de los edificios. Sigue los puntos de referencia, apunta el móvil hacia delante y toca Siguiente mientras caminas.", wf_got_it: "Entendido" },
    "fr": { dir_sf_unconf: "Accès sans marches non confirmé", dir_sf_unconf_msg: "L’accès sans marches n’est pas confirmé sur tout le trajet. Suivez les panneaux ou demandez au personnel.", wf_nogps_ttl: "Mode intérieur sans GPS :", wf_nogps_msg: "Le GPS s’interrompt dans les bâtiments. Suivez les repères proches, pointez le téléphone devant vous et touchez Suivant en marchant.", wf_got_it: "Compris" },
    "de": { dir_sf_unconf: "Stufenfrei nicht bestätigt", dir_sf_unconf_msg: "Der stufenfreie Zugang ist nicht für die ganze Route bestätigt. Achten Sie auf Schilder oder fragen Sie das Personal.", wf_nogps_ttl: "Innenmodus ohne GPS:", wf_nogps_msg: "GPS pausiert in Gebäuden. Folgen Sie Orientierungspunkten, halten Sie das Telefon nach vorn und tippen Sie beim Gehen auf Weiter.", wf_got_it: "Verstanden" },
    "pt": { dir_sf_unconf: "Acesso sem escadas não confirmado", dir_sf_unconf_msg: "O acesso sem escadas não está confirmado em todo o trajeto. Siga as placas ou pergunte à equipe.", wf_nogps_ttl: "Modo interno sem GPS:", wf_nogps_msg: "O GPS para dentro dos edifícios. Siga os pontos de referência, aponte o celular para a frente e toque em Próximo enquanto caminha.", wf_got_it: "Entendi" },
    "it": { dir_sf_unconf: "Accesso senza gradini non confermato", dir_sf_unconf_msg: "L’accesso senza gradini non è confermato su tutto il percorso. Segui i cartelli o chiedi al personale.", wf_nogps_ttl: "Modalità interna senza GPS:", wf_nogps_msg: "Il GPS si interrompe negli edifici. Segui i punti di riferimento, punta il telefono in avanti e tocca Avanti mentre cammini.", wf_got_it: "Ho capito" },
    "ja": { dir_sf_unconf: "段差なし未確認", dir_sf_unconf_msg: "このルートの一部は段差がないことを確認できていません。案内表示を見るか、スタッフにお尋ねください。", wf_nogps_ttl: "GPSなし屋内モード：", wf_nogps_msg: "建物内ではGPSが止まります。近くの目印をたどり、スマートフォンを前に向け、歩きながら「次へ」を押してください。", wf_got_it: "了解" },
    "ko": { dir_sf_unconf: "계단 없는 경로 미확인", dir_sf_unconf_msg: "이 경로 일부는 계단이 없는지 확인되지 않았습니다. 안내 표지를 보거나 직원에게 문의하세요.", wf_nogps_ttl: "GPS 없는 실내 모드:", wf_nogps_msg: "건물 안에서는 GPS가 멈춥니다. 가까운 지형지물을 따라가며 휴대폰을 앞으로 향하고 걸으면서 다음을 누르세요.", wf_got_it: "확인" },
    "zh": { dir_sf_unconf: "无障碍未确认", dir_sf_unconf_msg: "此路线并非全程确认无障碍。请留意标识或询问工作人员。", wf_nogps_ttl: "室内无GPS模式：", wf_nogps_msg: "GPS在建筑物内会暂停。请跟随附近地标，将手机朝向前方，边走边点击“下一步”。", wf_got_it: "知道了" },
    "zh-TW": { dir_sf_unconf: "無障礙未確認", dir_sf_unconf_msg: "此路線並非全程確認無障礙。請留意標示或詢問工作人員。", wf_nogps_ttl: "室內無GPS模式：", wf_nogps_msg: "GPS在建築物內會暫停。請跟隨附近地標，將手機朝向前方，邊走邊點選「下一步」。", wf_got_it: "知道了" },
    "ar": { dir_sf_unconf: "المسار بلا سلالم غير مؤكد", dir_sf_unconf_msg: "لم يتم التأكد من خلو المسار كله من السلالم. اتبع اللافتات أو اسأل الموظفين.", wf_nogps_ttl: "وضع داخلي بدون GPS:", wf_nogps_msg: "يتوقف نظام GPS داخل المباني. اتبع المعالم القريبة ووجّه هاتفك إلى الأمام واضغط التالي أثناء السير.", wf_got_it: "حسنًا" },
    "tr": { dir_sf_unconf: "Basamaksız erişim doğrulanmadı", dir_sf_unconf_msg: "Bu rotanın tamamı için basamaksız erişim doğrulanmadı. Tabelalara bakın veya personele sorun.", wf_nogps_ttl: "GPS’siz iç mekân modu:", wf_nogps_msg: "GPS binaların içinde durur. Yakındaki işaretleri izleyin, telefonu ileri tutun ve yürürken İleri’ye dokunun.", wf_got_it: "Anladım" },
    "id": { dir_sf_unconf: "Bebas tangga belum dipastikan", dir_sf_unconf_msg: "Akses bebas tangga belum dipastikan untuk seluruh rute. Periksa rambu atau tanya petugas.", wf_nogps_ttl: "Mode dalam ruangan tanpa GPS:", wf_nogps_msg: "GPS berhenti di dalam gedung. Ikuti penanda terdekat, arahkan ponsel ke depan, dan ketuk Berikutnya sambil berjalan.", wf_got_it: "Mengerti" }
  };
  Object.keys(SAFETY_I18N).forEach(function (lang) {
    if (STRINGS[lang]) Object.assign(STRINGS[lang], SAFETY_I18N[lang]);
  });

  // Round 7 Locations Pack Switcher Localization (all 14 locales; en-US inherits en)
  const VENUES_I18N = {
    en: {
      loc_browse_places: "Browse Places", loc_unselect: "Unselect", loc_outdoor_map: "Outdoor Map",
      loc_tap_below: "Tap a venue below", loc_ai_info: "AI info",
      loc_filter_ph: "Filter malls, hospitals, airports…", loc_all: "All",
      loc_sec_mall: "Malls", loc_sec_hospital: "Hospitals", loc_sec_campus: "Campuses",
      loc_sec_transit: "Transit", loc_sec_other: "Other",
      loc_hdr_nearby: "Nearby Venues", loc_hdr_switch: "Switch to Another Venue", loc_hdr_all: "All Mapped Venues",
      loc_in_view: "In View", loc_active: "Active",
      loc_place: "place", loc_places: "places", loc_floor: "floor", loc_floors: "floors",
      loc_no_match: "No mapped venue matches", loc_show_all: "Show all venues",
      loc_all_locations: "All Venues", loc_by_wing: "By Wing", loc_route_btn: "Route",
      loc_search_inside: "Search inside {name}…",
      loc_unselected_toast: "Unselected {name} · Outdoor Map", loc_viewing_outdoor: "Viewing Outdoor Map",
      loc_terms_aria: "Terms & layout sources", loc_key_landmarks: "Key Landmarks",
      ff_toast_landmarks: "Floorplan · Key landmarks ({floor}) — zoom in for all"
    },
    ar: {
      loc_browse_places: "تصفح الأماكن", loc_unselect: "إلغاء التحديد", loc_outdoor_map: "الخريطة الخارجية",
      loc_tap_below: "اختر موقعاً أدناه", loc_ai_info: "معلومات AI",
      loc_filter_ph: "تصفية المولات والمستشفيات والمطارات…", loc_all: "الكل",
      loc_sec_mall: "مولات", loc_sec_hospital: "مستشفيات", loc_sec_campus: "جامعات",
      loc_sec_transit: "مواصلات", loc_sec_other: "أخرى",
      loc_hdr_nearby: "مواقع قريبة", loc_hdr_switch: "التبديل إلى موقع آخر", loc_hdr_all: "جميع المواقع المرسومة",
      loc_in_view: "في العرض", loc_active: "نشط",
      loc_place: "مكان", loc_places: "مكان", loc_floor: "طابق", loc_floors: "طوابق",
      loc_no_match: "لا يوجد موقع مطابق", loc_show_all: "عرض جميع المواقع",
      loc_all_locations: "جميع المواقع", loc_by_wing: "حسب الجناح", loc_route_btn: "مسار",
      loc_search_inside: "ابحث داخل {name}…",
      loc_unselected_toast: "تم إلغاء تحديد {name} · الخريطة الخارجية", loc_viewing_outdoor: "عرض الخريطة الخارجية",
      loc_terms_aria: "الشروط ومصادر المخطط", loc_key_landmarks: "أبرز المعالم",
      ff_toast_landmarks: "مخطط الطابق · أبرز المعالم ({floor}) — كبّر لعرض الكل"
    },
    es: {
      loc_browse_places: "Explorar lugares", loc_unselect: "Quitar", loc_outdoor_map: "Mapa exterior",
      loc_tap_below: "Elige una ubicación abajo", loc_ai_info: "Info IA",
      loc_filter_ph: "Filtrar centros, hospitales, aeropuertos…", loc_all: "Todos",
      loc_sec_mall: "Centros", loc_sec_hospital: "Hospitales", loc_sec_campus: "Campus",
      loc_sec_transit: "Transporte", loc_sec_other: "Otros",
      loc_hdr_nearby: "Lugares cercanos", loc_hdr_switch: "Cambiar a otro lugar", loc_hdr_all: "Todos los lugares",
      loc_in_view: "En vista", loc_active: "Activo",
      loc_place: "lugar", loc_places: "lugares", loc_floor: "planta", loc_floors: "plantas",
      loc_no_match: "Ningún lugar coincide con", loc_show_all: "Mostrar todos los lugares",
      loc_all_locations: "Todos los lugares", loc_by_wing: "Por ala", loc_route_btn: "Ruta",
      loc_search_inside: "Buscar en {name}…",
      loc_unselected_toast: "{name} quitado · Mapa exterior", loc_viewing_outdoor: "Viendo mapa exterior",
      loc_terms_aria: "Términos y fuentes del plano", loc_key_landmarks: "Puntos clave",
      ff_toast_landmarks: "Plano · Puntos clave ({floor}) — acerca para ver todo"
    },
    fr: {
      loc_browse_places: "Parcourir les lieux", loc_unselect: "Quitter", loc_outdoor_map: "Carte extérieure",
      loc_tap_below: "Choisissez un lieu ci-dessous", loc_ai_info: "Info IA",
      loc_filter_ph: "Filtrer centres, hôpitaux, aéroports…", loc_all: "Tous",
      loc_sec_mall: "Centres", loc_sec_hospital: "Hôpitaux", loc_sec_campus: "Campus",
      loc_sec_transit: "Transports", loc_sec_other: "Autres",
      loc_hdr_nearby: "Lieux proches", loc_hdr_switch: "Changer de lieu", loc_hdr_all: "Tous les lieux",
      loc_in_view: "À l'écran", loc_active: "Actif",
      loc_place: "lieu", loc_places: "lieux", loc_floor: "étage", loc_floors: "étages",
      loc_no_match: "Aucun lieu ne correspond à", loc_show_all: "Afficher tous les lieux",
      loc_all_locations: "Tous les lieux", loc_by_wing: "Par aile", loc_route_btn: "Trajet",
      loc_search_inside: "Rechercher dans {name}…",
      loc_unselected_toast: "{name} désélectionné · Carte extérieure", loc_viewing_outdoor: "Carte extérieure",
      loc_terms_aria: "Conditions et sources du plan", loc_key_landmarks: "Repères clés",
      ff_toast_landmarks: "Plan · Repères clés ({floor}) — zoomez pour tout voir"
    },
    de: {
      loc_browse_places: "Orte durchsuchen", loc_unselect: "Abwählen", loc_outdoor_map: "Außenkarte",
      loc_tap_below: "Unten einen Ort wählen", loc_ai_info: "KI-Info",
      loc_filter_ph: "Center, Kliniken, Flughäfen filtern…", loc_all: "Alle",
      loc_sec_mall: "Center", loc_sec_hospital: "Kliniken", loc_sec_campus: "Campus",
      loc_sec_transit: "Verkehr", loc_sec_other: "Sonstige",
      loc_hdr_nearby: "Orte in der Nähe", loc_hdr_switch: "Anderen Ort wählen", loc_hdr_all: "Alle kartierten Orte",
      loc_in_view: "Im Blick", loc_active: "Aktiv",
      loc_place: "Ort", loc_places: "Orte", loc_floor: "Etage", loc_floors: "Etagen",
      loc_no_match: "Kein Ort passt zu", loc_show_all: "Alle Orte anzeigen",
      loc_all_locations: "Alle Orte", loc_by_wing: "Nach Flügel", loc_route_btn: "Route",
      loc_search_inside: "In {name} suchen…",
      loc_unselected_toast: "{name} abgewählt · Außenkarte", loc_viewing_outdoor: "Außenkarte aktiv",
      loc_terms_aria: "Hinweise & Planquellen", loc_key_landmarks: "Wichtige Orte",
      ff_toast_landmarks: "Grundriss · Wichtige Orte ({floor}) — für alle zoomen"
    },
    pt: {
      loc_browse_places: "Ver locais", loc_unselect: "Remover", loc_outdoor_map: "Mapa externo",
      loc_tap_below: "Toque em um local abaixo", loc_ai_info: "Info IA",
      loc_filter_ph: "Filtrar shoppings, hospitais, aeroportos…", loc_all: "Todos",
      loc_sec_mall: "Shoppings", loc_sec_hospital: "Hospitais", loc_sec_campus: "Campus",
      loc_sec_transit: "Transporte", loc_sec_other: "Outros",
      loc_hdr_nearby: "Locais próximos", loc_hdr_switch: "Trocar de local", loc_hdr_all: "Todos os locais",
      loc_in_view: "Na tela", loc_active: "Ativo",
      loc_place: "local", loc_places: "locais", loc_floor: "andar", loc_floors: "andares",
      loc_no_match: "Nenhum local corresponde a", loc_show_all: "Mostrar todos os locais",
      loc_all_locations: "Todos os locais", loc_by_wing: "Por ala", loc_route_btn: "Rota",
      loc_search_inside: "Buscar em {name}…",
      loc_unselected_toast: "{name} removido · Mapa externo", loc_viewing_outdoor: "Vendo mapa externo",
      loc_terms_aria: "Termos e fontes do mapa", loc_key_landmarks: "Principais pontos",
      ff_toast_landmarks: "Planta · Principais pontos ({floor}) — aproxime para ver tudo"
    },
    it: {
      loc_browse_places: "Esplora luoghi", loc_unselect: "Deseleziona", loc_outdoor_map: "Mappa esterna",
      loc_tap_below: "Tocca un luogo qui sotto", loc_ai_info: "Info IA",
      loc_filter_ph: "Filtra centri, ospedali, aeroporti…", loc_all: "Tutti",
      loc_sec_mall: "Centri", loc_sec_hospital: "Ospedali", loc_sec_campus: "Campus",
      loc_sec_transit: "Trasporti", loc_sec_other: "Altri",
      loc_hdr_nearby: "Luoghi vicini", loc_hdr_switch: "Passa a un altro luogo", loc_hdr_all: "Tutti i luoghi",
      loc_in_view: "In vista", loc_active: "Attivo",
      loc_place: "luogo", loc_places: "luoghi", loc_floor: "piano", loc_floors: "piani",
      loc_no_match: "Nessun luogo corrisponde a", loc_show_all: "Mostra tutti i luoghi",
      loc_all_locations: "Tutti i luoghi", loc_by_wing: "Per ala", loc_route_btn: "Percorso",
      loc_search_inside: "Cerca in {name}…",
      loc_unselected_toast: "{name} deselezionato · Mappa esterna", loc_viewing_outdoor: "Mappa esterna",
      loc_terms_aria: "Termini e fonti della mappa", loc_key_landmarks: "Punti principali",
      ff_toast_landmarks: "Planimetria · Punti principali ({floor}) — ingrandisci per tutti"
    },
    ja: {
      loc_browse_places: "施設内を見る", loc_unselect: "解除", loc_outdoor_map: "屋外マップ",
      loc_tap_below: "下から施設を選択", loc_ai_info: "AI情報",
      loc_filter_ph: "モール・病院・空港を絞り込み…", loc_all: "すべて",
      loc_sec_mall: "モール", loc_sec_hospital: "病院", loc_sec_campus: "大学",
      loc_sec_transit: "交通", loc_sec_other: "その他",
      loc_hdr_nearby: "近くの施設", loc_hdr_switch: "別の施設に切替", loc_hdr_all: "登録済みの施設",
      loc_in_view: "表示中", loc_active: "選択中",
      loc_place: "件", loc_places: "件", loc_floor: "階", loc_floors: "フロア",
      loc_no_match: "一致する施設がありません", loc_show_all: "すべての施設を表示",
      loc_all_locations: "すべての施設", loc_by_wing: "エリア別", loc_route_btn: "ルート",
      loc_search_inside: "{name}内を検索…",
      loc_unselected_toast: "{name}を解除 · 屋外マップ", loc_viewing_outdoor: "屋外マップを表示中",
      loc_terms_aria: "規約とマップ出典", loc_key_landmarks: "主な目印",
      ff_toast_landmarks: "フロア図 · 主な目印 ({floor}) — 拡大で全表示"
    },
    ko: {
      loc_browse_places: "장소 둘러보기", loc_unselect: "선택 해제", loc_outdoor_map: "야외 지도",
      loc_tap_below: "아래에서 장소를 선택하세요", loc_ai_info: "AI 정보",
      loc_filter_ph: "쇼핑몰, 병원, 공항 필터링…", loc_all: "전체",
      loc_sec_mall: "쇼핑몰", loc_sec_hospital: "병원", loc_sec_campus: "캠퍼스",
      loc_sec_transit: "교통", loc_sec_other: "기타",
      loc_hdr_nearby: "주변 장소", loc_hdr_switch: "다른 장소로 전환", loc_hdr_all: "모든 지도 장소",
      loc_in_view: "화면 내", loc_active: "활성",
      loc_place: "곳", loc_places: "곳", loc_floor: "층", loc_floors: "개 층",
      loc_no_match: "일치하는 장소가 없습니다", loc_show_all: "모든 장소 보기",
      loc_all_locations: "모든 장소", loc_by_wing: "구역별", loc_route_btn: "경로",
      loc_search_inside: "{name} 내부 검색…",
      loc_unselected_toast: "{name} 해제됨 · 야외 지도", loc_viewing_outdoor: "야외 지도 보기",
      loc_terms_aria: "약관 및 도면 출처", loc_key_landmarks: "주요 랜드마크",
      ff_toast_landmarks: "평면도 · 주요 랜드마크 ({floor}) — 확대 시 전체 표시"
    },
    zh: {
      loc_browse_places: "浏览场所", loc_unselect: "取消选择", loc_outdoor_map: "室外地图",
      loc_tap_below: "点击下方场所进入", loc_ai_info: "AI 信息",
      loc_filter_ph: "筛选商场、医院、机场…", loc_all: "全部",
      loc_sec_mall: "商场", loc_sec_hospital: "医院", loc_sec_campus: "校园",
      loc_sec_transit: "交通", loc_sec_other: "其他",
      loc_hdr_nearby: "附近场所", loc_hdr_switch: "切换其他场所", loc_hdr_all: "所有已绘场所",
      loc_in_view: "视野内", loc_active: "当前",
      loc_place: "个地点", loc_places: "个地点", loc_floor: "层", loc_floors: "层",
      loc_no_match: "没有匹配的场所", loc_show_all: "显示全部场所",
      loc_all_locations: "全部场所", loc_by_wing: "按区域", loc_route_btn: "路线",
      loc_search_inside: "在 {name} 内搜索…",
      loc_unselected_toast: "已退出 {name} · 室外地图", loc_viewing_outdoor: "正在查看室外地图",
      loc_terms_aria: "条款与布局来源", loc_key_landmarks: "主要地标",
      ff_toast_landmarks: "平面图 · 主要地标 ({floor}) — 放大查看全部"
    },
    "zh-TW": {
      loc_browse_places: "瀏覽場所", loc_unselect: "取消選取", loc_outdoor_map: "室外地圖",
      loc_tap_below: "點擊下方場所進入", loc_ai_info: "AI 資訊",
      loc_filter_ph: "篩選商場、醫院、機場…", loc_all: "全部",
      loc_sec_mall: "商場", loc_sec_hospital: "醫院", loc_sec_campus: "校園",
      loc_sec_transit: "交通", loc_sec_other: "其他",
      loc_hdr_nearby: "附近場所", loc_hdr_switch: "切換其他場所", loc_hdr_all: "所有已繪場所",
      loc_in_view: "視野內", loc_active: "目前",
      loc_place: "個地點", loc_places: "個地點", loc_floor: "層", loc_floors: "層",
      loc_no_match: "沒有符合的場所", loc_show_all: "顯示全部場所",
      loc_all_locations: "全部場所", loc_by_wing: "依區域", loc_route_btn: "路線",
      loc_search_inside: "在 {name} 內搜尋…",
      loc_unselected_toast: "已退出 {name} · 室外地圖", loc_viewing_outdoor: "正在檢視室外地圖",
      loc_terms_aria: "條款與圖資來源", loc_key_landmarks: "主要地標",
      ff_toast_landmarks: "平面圖 · 主要地標 ({floor}) — 放大查看全部"
    },
    tr: {
      loc_browse_places: "Yerlere Göz At", loc_unselect: "Seçimi Kaldır", loc_outdoor_map: "Dış Harita",
      loc_tap_below: "Aşağıdan bir konum seçin", loc_ai_info: "AI bilgisi",
      loc_filter_ph: "AVM, hastane, havalimanı filtrele…", loc_all: "Tümü",
      loc_sec_mall: "AVM", loc_sec_hospital: "Hastane", loc_sec_campus: "Kampüs",
      loc_sec_transit: "Ulaşım", loc_sec_other: "Diğer",
      loc_hdr_nearby: "Yakın Konumlar", loc_hdr_switch: "Başka Konuma Geç", loc_hdr_all: "Tüm Haritalı Konumlar",
      loc_in_view: "Görünümde", loc_active: "Aktif",
      loc_place: "yer", loc_places: "yer", loc_floor: "kat", loc_floors: "kat",
      loc_no_match: "Eşleşen konum bulunamadı", loc_show_all: "Tüm konumları göster",
      loc_all_locations: "Tüm Konumlar", loc_by_wing: "Kanada Göre", loc_route_btn: "Rota",
      loc_search_inside: "{name} içinde ara…",
      loc_unselected_toast: "{name} seçimi kaldırıldı · Dış Harita", loc_viewing_outdoor: "Dış Harita görüntüleniyor",
      loc_terms_aria: "Koşullar ve plan kaynakları", loc_key_landmarks: "Önemli Noktalar",
      ff_toast_landmarks: "Kat Planı · Önemli noktalar ({floor}) — tümü için yakınlaştırın"
    },
    id: {
      loc_browse_places: "Jelajahi Tempat", loc_unselect: "Batal Pilih", loc_outdoor_map: "Peta Luar",
      loc_tap_below: "Ketuk lokasi di bawah", loc_ai_info: "Info AI",
      loc_filter_ph: "Saring mal, rumah sakit, bandara…", loc_all: "Semua",
      loc_sec_mall: "Mal", loc_sec_hospital: "Rumah Sakit", loc_sec_campus: "Kampus",
      loc_sec_transit: "Transportasi", loc_sec_other: "Lainnya",
      loc_hdr_nearby: "Lokasi Terdekat", loc_hdr_switch: "Pindah ke Lokasi Lain", loc_hdr_all: "Semua Lokasi Terpetakan",
      loc_in_view: "Di Layar", loc_active: "Aktif",
      loc_place: "tempat", loc_places: "tempat", loc_floor: "lantai", loc_floors: "lantai",
      loc_no_match: "Tidak ada lokasi yang cocok", loc_show_all: "Tampilkan semua lokasi",
      loc_all_locations: "Semua Lokasi", loc_by_wing: "Per Area", loc_route_btn: "Rute",
      loc_search_inside: "Cari di dalam {name}…",
      loc_unselected_toast: "{name} dibatalkan · Peta Luar", loc_viewing_outdoor: "Menampilkan Peta Luar",
      loc_terms_aria: "Ketentuan & sumber denah", loc_key_landmarks: "Landmark Utama",
      ff_toast_landmarks: "Denah · Landmark utama ({floor}) — perbesar untuk semua"
    }
  };
  Object.keys(VENUES_I18N).forEach(function (lang) {
    if (STRINGS[lang]) Object.assign(STRINGS[lang], VENUES_I18N[lang]);
  });
  // === INDOORSTEP_I18N_STRINGS_END ===

  function normalize(raw) {
    if (!raw) return null;
    const s = String(raw).trim().replace(/_/g, "-");
    const low = s.toLowerCase();
    if (low === "en-us") return "en-US";
    if (low === "zh-tw" || low === "zh-hk" || low === "zh-mo" || low === "zh-hant") return "zh-TW";
    if (low.startsWith("zh")) return "zh";
    const base = low.split("-")[0];
    if (LANG_META[base]) return base;
    return null;
  }

  function readUrlLang() {
    try {
      const qs = new URLSearchParams(location.search || "");
      const qLang = qs.get("lang");
      if (qLang) {
        const n = normalize(qLang);
        if (n) return n;
      }
      if (location.hash && location.hash.indexOf("?") >= 0) {
        const hq = new URLSearchParams(location.hash.slice(location.hash.indexOf("?") + 1));
        const hLang = hq.get("lang");
        if (hLang) {
          const n2 = normalize(hLang);
          if (n2) return n2;
        }
      }
    } catch (e) {}
    return null;
  }

  function detectBrowserLang() {
    try {
      const list = (navigator.languages && navigator.languages.length) ? navigator.languages : [navigator.language || "en"];
      for (let i = 0; i < list.length; i++) {
        const n = normalize(list[i]);
        if (n) return n;
      }
    } catch (e) {}
    return "en";
  }

  function detectLang() {
    const urlL = readUrlLang();
    if (urlL) return urlL;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const n = normalize(saved);
        if (n) return n;
      }
    } catch (e) {}
    // Always default to English unless the user explicitly switches language (or passes ?lang=).
    return "en";
  }

  let currentLang = detectLang();
  const listeners = [];

  function getLang() { return currentLang; }
  function getMeta(code) { return LANG_META[normalize(code) || currentLang] || LANG_META.en; }
  function isRtl(code) { return Boolean(getMeta(code).rtl); }
  function getUnits(code) { return getMeta(code).units || "metric"; }
  function getBcp47(code) { return getMeta(code).bcp47 || "en-GB"; }

  function t(key, vars, langOverride) {
    const code = normalize(langOverride) || currentLang;
    const dict = STRINGS[code] || STRINGS.en;
    let raw = dict[key];
    if (raw === undefined && code === "en-US") raw = STRINGS.en[key];
    if (raw === undefined) raw = STRINGS.en[key];
    if (raw === undefined) return key;
    if (!vars) return raw;
    return String(raw).replace(/\{(\w+)\}/g, function (_, k) {
      return vars[k] !== undefined && vars[k] !== null ? String(vars[k]) : "";
    });
  }

  function applyDom(container) {
    const rootEl = container || document;
    const meta = getMeta(currentLang);
    if (rootEl === document && document.documentElement) {
      document.documentElement.lang = meta.bcp47;
      document.documentElement.dir = meta.rtl ? "rtl" : "ltr";
      document.documentElement.dataset.cpLang = currentLang;
    }
    rootEl.querySelectorAll("[data-i18n]").forEach(function (el) {
      const k = el.getAttribute("data-i18n");
      if (k) el.textContent = t(k);
    });
    rootEl.querySelectorAll("[data-i18n-ph]").forEach(function (el) {
      const k = el.getAttribute("data-i18n-ph");
      if (k) el.setAttribute("placeholder", t(k));
    });
    rootEl.querySelectorAll("[data-i18n-title]").forEach(function (el) {
      const k = el.getAttribute("data-i18n-title");
      if (k) el.setAttribute("title", t(k));
    });
    rootEl.querySelectorAll("[data-i18n-aria]").forEach(function (el) {
      const k = el.getAttribute("data-i18n-aria");
      if (k) el.setAttribute("aria-label", t(k));
    });
    rootEl.querySelectorAll("select[data-lang-picker], select[data-site-lang-picker]").forEach(function (sel) {
      sel.value = currentLang;
      sel.setAttribute("data-selected-lang", currentLang);
      sel.title = meta.name ? ("Language: " + meta.name) : "Language";
      Array.prototype.forEach.call(sel.options || [], function (o) {
        const isSel = (o.value === currentLang);
        o.selected = isSel;
        o.defaultSelected = isSel;
      });
    });
  }

  function syncUrlLangParam(norm) {
    try {
      if (typeof window === "undefined" || !window.location || !window.history || typeof window.history.replaceState !== "function") return;
      const u = new URL(window.location.href);
      if (u.searchParams.has("lang") && u.searchParams.get("lang") !== norm) {
        u.searchParams.set("lang", norm);
        window.history.replaceState(window.history.state, "", u.pathname + u.search + u.hash);
      }
    } catch (e) {}
  }

  const _localeLoadPromises = {};
  function registerLocalePack(code, payload) {
    const norm = normalize(code);
    if (!norm || !payload || typeof payload !== "object") return false;
    if (payload.strings && typeof payload.strings === "object") {
      STRINGS[norm] = Object.assign({}, STRINGS[norm] || {}, payload.strings);
    }
    if (payload.route && typeof payload.route === "object") {
      ROUTE_DICT[norm] = Object.assign({}, ROUTE_DICT[norm] || {}, payload.route);
    }
    if (norm === currentLang && typeof document !== "undefined") {
      applyDom(document);
      listeners.forEach(function (fn) { try { fn(norm, getMeta(norm)); } catch (e) {} });
    }
    return true;
  }
  function ensureLocaleLoaded(code) {
    const norm = normalize(code) || currentLang;
    if (!norm || norm === "en" || norm === "en-US") return Promise.resolve(true);
    if (STRINGS[norm] && ROUTE_DICT[norm]) return Promise.resolve(true);
    if (typeof document === "undefined" || typeof window === "undefined") return Promise.resolve(false);
    const iMap = window.__ISTEP_CHUNKS__ && window.__ISTEP_CHUNKS__.i18n;
    const rel = iMap && iMap[norm];
    if (!rel) return Promise.resolve(Boolean(STRINGS[norm]));
    if (_localeLoadPromises[norm]) return _localeLoadPromises[norm];
    _localeLoadPromises[norm] = new Promise(function (resolve) {
      const s = document.createElement("script");
      s.src = "./" + rel;
      s.async = true;
      s.onload = function () { resolve(Boolean(STRINGS[norm])); };
      s.onerror = function () { delete _localeLoadPromises[norm]; resolve(false); };
      (document.head || document.documentElement).appendChild(s);
    });
    return _localeLoadPromises[norm];
  }

  function setLang(code, persist) {
    const norm = normalize(code) || "en";
    currentLang = norm;
    if (persist !== false) {
      try { localStorage.setItem(STORAGE_KEY, norm); } catch (e) {}
      syncUrlLangParam(norm);
    }
    if (norm !== "en" && norm !== "en-US" && (!STRINGS[norm] || !ROUTE_DICT[norm])) {
      ensureLocaleLoaded(norm);
    }
    applyDom(document);
    listeners.forEach(function (fn) { try { fn(norm, getMeta(norm)); } catch (e) {} });
    try {
      if (typeof window !== "undefined" && typeof CustomEvent === "function") {
        window.dispatchEvent(new CustomEvent("indoorstep-lang-change", { detail: { lang: norm, apiLang: norm.split("-")[0] } }));
      }
    } catch (e) {}
    return norm;
  }

  function onChange(fn) {
    if (typeof fn === "function") listeners.push(fn);
  }

  function populateSelect(sel, opts) {
    if (!sel) return;
    const compact = Boolean(opts && opts.compact);
    sel.innerHTML = "";
    sel.setAttribute("data-lang-picker", "1");
    LANGUAGES.forEach(function (l) {
      const opt = document.createElement("option");
      opt.value = l.code;
      opt.textContent = compact
        ? l.short
        : (l.short === l.name ? l.name : (l.short + " · " + l.name));
      const isCur = (l.code === currentLang);
      opt.selected = isCur;
      opt.defaultSelected = isCur;
      sel.appendChild(opt);
    });
    sel.value = currentLang;
    sel.setAttribute("data-selected-lang", currentLang);
    const meta = getMeta(currentLang);
    if (meta && meta.name) sel.title = "Language: " + meta.name;
    if (!sel._istepLangBound) {
      sel._istepLangBound = true;
      sel.addEventListener("change", function () {
        setLang(sel.value, true);
      });
    }
  }
  if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
    const resyncLangFromStorage = function () {
      const next = detectLang();
      if (next && next !== currentLang) {
        setLang(next, false);
      } else {
        applyDom(document);
      }
    };
    window.addEventListener("storage", function (ev) {
      if (ev && ev.key === STORAGE_KEY) {
        const next = normalize(ev.newValue) || detectLang();
        if (next && next !== currentLang) setLang(next, false);
        else applyDom(document);
      }
    });
    window.addEventListener("pageshow", resyncLangFromStorage);
  }

  function speak(text, langOverride, opts) {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
    let langArg = langOverride;
    let o = opts || {};
    if (langOverride && typeof langOverride === "object") {
      o = langOverride;
      langArg = o.lang;
    }
    try {
      window.speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(String(text || ""));
      u.lang = getBcp47(langArg);
      u.rate = isFinite(o.rate) ? o.rate : 1.0;
      let settled = false;
      const done = () => {
        if (settled) return;
        settled = true;
        if (typeof o.onEnd === "function") { try { o.onEnd(); } catch (_) {} }
      };
      u.onend = done;
      u.onerror = done;
      window.speechSynthesis.speak(u);
      return true;
    } catch (e) {
      if (typeof o.onEnd === "function") { try { o.onEnd(); } catch (_) {} }
      return false;
    }
  }

  function stopSpeaking() {
    try {
      if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
    } catch (e) {}
  }

  // Generate ready-to-paste Airbnb / Booking.com / WhatsApp multilingual arrival message
  function buildGuestMessage(opts) {
    const o = opts || {};
    const lang = normalize(o.lang) || currentLang;
    const stops = Array.isArray(o.stops) ? o.stops : [];
    const lines = [];
    lines.push(t("gm_header", { name: o.propertyName || "Arrival" }, lang));
    stops.forEach(function (st, idx) {
      const icon = st.icon || "📍";
      const lbl = st.label || st.spot || t("gm_step", { n: idx + 1 }, lang);
      const flStr = st.floor ? (" · " + t("gm_floor", { floor: st.floor }, lang)) : "";
      lines.push((idx + 1) + ". " + icon + " " + lbl + flStr + " — " + st.code);
    });
    if (o.note) lines.push(t("gm_note", { note: o.note }, lang));
    lines.push("");
    lines.push(t("gm_cta", null, lang));
    lines.push(o.url || "");
    lines.push(t("gm_footer", null, lang));
    return lines.join("\n");
  }

  // Localize dynamically constructed turn-by-turn route strings into any of the 12 non-English languages
  // while keeping venue/shop/lift proper names untouched.
  // === INDOORSTEP_I18N_ROUTE_START ===
  const ROUTE_DICT = {
    es: {
      walkOutTo: "Camina {d} al exterior hasta {t}", walkTo: "Camina {d} hasta {t}",
      walkAlong: "Camina {d} por {t}", walkThrough: "Camina {d} a través de {t}",
      contTo: "Continúa {d} hasta {t}", contAlong: "Continúa {d} por {t}", contThrough: "Continúa {d} a través de {t}",
      takeUp: "Toma {c} y sube {n} {fl}", takeDown: "Toma {c} y baja {n} {fl}",
      takeStairsUp: "Sube {n} {fl} por las escaleras", takeStairsDown: "Baja {n} {fl} por las escaleras",
      useAccessUp: "Sube {n} {fl} (acceso entre plantas)", useAccessDown: "Baja {n} {fl} (acceso entre plantas)",
      goUpWalk: "Sube {n} {fl} y camina {d}", goDownWalk: "Baja {n} {fl} y camina {d}",
      goUpTo: "Sube {n} {fl} hasta {t}", goDownTo: "Baja {n} {fl} hasta {t}",
      toDest: " hasta {t}", cross: "Cruza {t} ({d})", arrivedAt: "Has llegado a {t}",
      goStraight: "Sigue recto {d}", turnLeftWalk: "Gira a la izquierda y camina {d}",
      turnRightWalk: "Gira a la derecha y camina {d}", uTurnWalk: "Da la vuelta y camina {d}",
      turnLeftOnto: "Gira a la izquierda hacia {t}", turnRightOnto: "Gira a la derecha hacia {t}",
      headDir: "Dirígete hacia {dir}", walkOnly: "Camina {d}",
      thenUp: "Luego ▲ Sube {n} {fl} a {t}", thenDown: "Luego ▼ Baja {n} {fl} a {t}",
      floorSg: "planta", floorPl: "plantas", stepSg: "paso", stepPl: "pasos",
      groundFloor: "Planta Baja", basement: "Sótano", floor: "Planta",
      sfRampCheck: "Rampa sin escaleras\u00A0✓", sfCheck: "Sin escaleras\u00A0✓",
      sfLift: "Ascensor sin escaleras", sfRamp: "Rampa sin escaleras",
      escNoSf: "Escalera mecánica (con escalones)", stairsNoSf: "Escaleras (con escalones)",
      stairs: "Escaleras", escalator: "Escalera mecánica", lift: "Ascensor",
      followSigns: "Sigue las señales locales para escaleras o ascensor",
      floorChange: "Cambio de planta", finalApproach: "Tramo final",
      outFootpaths: "Senderos exteriores", outWalk: "Tramo exterior", sfWalkway: "Pasarela sin escaleras",
      sameFloor: "Misma planta que el destino", destReached: "Destino alcanzado",
      arrived: "Llegaste", complete: "Completo", start: "Inicio",
      passing: "Pasando por ", pass: "Pasa por ", near: "Cerca de ", toward: "Hacia ",
      boardOn: "Toma en ", avoidLift: "Evitando ascensor fuera de servicio",
      viaStairs: "Por escaleras", viaEsc: "Por escalera mecánica", viaLift: "Por ascensor", via: "vía ",
      outOfOrder: "¿Fuera de servicio? Recalcular", noSfRoute: "Sin ruta en ascensor",
      preview: "Vista previa", live: "En vivo", done: "Listo", def: "Predeterminada",
      enter: "Entra en ", exit: "Sal en ", outdoors: "Exterior",
      dirs: { north: "el norte", south: "el sur", east: "el este", west: "el oeste", northeast: "el noreste", northwest: "el noroeste", southeast: "el sureste", southwest: "el suroeste" }
    },
    fr: {
      walkOutTo: "Marchez {d} à l’extérieur jusqu’à {t}", walkTo: "Marchez {d} jusqu’à {t}",
      walkAlong: "Marchez {d} le long de {t}", walkThrough: "Marchez {d} à travers {t}",
      contTo: "Continuez {d} jusqu’à {t}", contAlong: "Continuez {d} le long de {t}", contThrough: "Continuez {d} à travers {t}",
      takeUp: "Prenez {c} et montez de {n} {fl}", takeDown: "Prenez {c} et descendez de {n} {fl}",
      takeStairsUp: "Montez {n} {fl} par les escaliers", takeStairsDown: "Descendez {n} {fl} par les escaliers",
      useAccessUp: "Montez de {n} {fl} (accès étages)", useAccessDown: "Descendez de {n} {fl} (accès étages)",
      goUpWalk: "Montez de {n} {fl} et marchez {d}", goDownWalk: "Descendez de {n} {fl} et marchez {d}",
      goUpTo: "Montez de {n} {fl} jusqu’à {t}", goDownTo: "Descendez de {n} {fl} jusqu’à {t}",
      toDest: " vers {t}", cross: "Traversez {t} ({d})", arrivedAt: "Arrivé à {t}",
      goStraight: "Allez tout droit sur {d}", turnLeftWalk: "Tournez à gauche et marchez {d}",
      turnRightWalk: "Tournez à droite et marchez {d}", uTurnWalk: "Faites demi-tour et marchez {d}",
      turnLeftOnto: "Tournez à gauche sur {t}", turnRightOnto: "Tournez à droite sur {t}",
      headDir: "Dirigez-vous vers {dir}", walkOnly: "Marchez {d}",
      thenUp: "Puis ▲ Montez de {n} {fl} vers {t}", thenDown: "Puis ▼ Descendez de {n} {fl} vers {t}",
      floorSg: "étage", floorPl: "étages", stepSg: "pas", stepPl: "pas",
      groundFloor: "Rez-de-chaussée", basement: "Sous-sol", floor: "Étage",
      sfRampCheck: "Rampe sans marches\u00A0✓", sfCheck: "Sans marches\u00A0✓",
      sfLift: "Ascenseur sans marches", sfRamp: "Rampe sans marches",
      escNoSf: "Escalator (avec marches)", stairsNoSf: "Escaliers (avec marches)",
      stairs: "Escaliers", escalator: "Escalator", lift: "Ascenseur",
      followSigns: "Suivez la signalétique locale pour les escaliers ou l’ascenseur",
      floorChange: "Changement d’étage", finalApproach: "Approche finale",
      outFootpaths: "Chemins piétons extérieurs", outWalk: "Trajet extérieur", sfWalkway: "Passerelle sans marches",
      sameFloor: "Même étage que la destination", destReached: "Destination atteinte",
      arrived: "Arrivé", complete: "Terminé", start: "Départ",
      passing: "En passant par ", pass: "Passez devant ", near: "Près de ", toward: "Vers ",
      boardOn: "Embarquez à ", avoidLift: "Ascenseur hors service évité",
      viaStairs: "Par escaliers", viaEsc: "Par escalator", viaLift: "Par ascenseur", via: "via ",
      outOfOrder: "Hors service ? Recalculer", noSfRoute: "Aucun itinéraire sans marches",
      preview: "Aperçu", live: "En cours", done: "Fait", def: "Par défaut",
      enter: "Entrée ", exit: "Sortie ", outdoors: "Extérieur",
      dirs: { north: "le nord", south: "le sud", east: "l’est", west: "l’ouest", northeast: "le nord-est", northwest: "le nord-ouest", southeast: "le sud-est", southwest: "le sud-ouest" }
    },
    de: {
      walkOutTo: "Gehen Sie {d} im Freien bis {t}", walkTo: "Gehen Sie {d} bis {t}",
      walkAlong: "Gehen Sie {d} entlang {t}", walkThrough: "Gehen Sie {d} durch {t}",
      contTo: "Weiter {d} bis {t}", contAlong: "Weiter {d} entlang {t}", contThrough: "Weiter {d} durch {t}",
      takeUp: "Nehmen Sie {c} {n} {fl} nach oben", takeDown: "Nehmen Sie {c} {n} {fl} nach unten",
      takeStairsUp: "Treppe {n} {fl} nach oben", takeStairsDown: "Treppe {n} {fl} nach unten",
      useAccessUp: "Etagenwechsel {n} {fl} nach oben", useAccessDown: "Etagenwechsel {n} {fl} nach unten",
      goUpWalk: "{n} {fl} nach oben & {d} gehen", goDownWalk: "{n} {fl} nach unten & {d} gehen",
      goUpTo: "{n} {fl} nach oben zu {t}", goDownTo: "{n} {fl} nach unten zu {t}",
      toDest: " zu {t}", cross: "Überqueren Sie {t} ({d})", arrivedAt: "Angekommen bei {t}",
      goStraight: "Geradeaus {d}", turnLeftWalk: "Links abbiegen und {d} gehen",
      turnRightWalk: "Rechts abbiegen und {d} gehen", uTurnWalk: "Wenden und {d} gehen",
      turnLeftOnto: "Links abbiegen auf {t}", turnRightOnto: "Rechts abbiegen auf {t}",
      headDir: "Richtung {dir}", walkOnly: "{d} gehen",
      thenUp: "Dann ▲ {n} {fl} hoch zu {t}", thenDown: "Dann ▼ {n} {fl} runter zu {t}",
      floorSg: "Etage", floorPl: "Etagen", stepSg: "Schritt", stepPl: "Schritte",
      groundFloor: "Erdgeschoss", basement: "Untergeschoss", floor: "Etage",
      sfRampCheck: "Stufenfreie Rampe\u00A0✓", sfCheck: "Stufenfrei\u00A0✓",
      sfLift: "Stufenfreier Aufzug", sfRamp: "Stufenfreie Rampe",
      escNoSf: "Rolltreppe (nicht stufenfrei)", stairsNoSf: "Treppe (nicht stufenfrei)",
      stairs: "Treppe", escalator: "Rolltreppe", lift: "Aufzug",
      followSigns: "Schildern zu Treppe, Rolltreppe oder Aufzug folgen",
      floorChange: "Etagenwechsel", finalApproach: "Letzter Abschnitt",
      outFootpaths: "Fußwege im Freien", outWalk: "Außenweg", sfWalkway: "Stufenfreier Übergang",
      sameFloor: "Gleiche Etage wie das Ziel", destReached: "Ziel erreicht",
      arrived: "Angekommen", complete: "Fertig", start: "Start",
      passing: "Vorbei an ", pass: "Vorbei an ", near: "Bei ", toward: "Richtung ",
      boardOn: "Einstieg auf ", avoidLift: "Defekter Aufzug wird umgangen",
      viaStairs: "Über Treppe", viaEsc: "Über Rolltreppe", viaLift: "Über Aufzug", via: "über ",
      outOfOrder: "Außer Betrieb? Neu berechnen", noSfRoute: "Keine stufenfreie Aufzugsroute",
      preview: "Vorschau", live: "Aktiv", done: "Erledigt", def: "Standard",
      enter: "Einstieg ", exit: "Ausstieg ", outdoors: "Außen",
      dirs: { north: "Norden", south: "Süden", east: "Osten", west: "Westen", northeast: "Nordosten", northwest: "Nordwesten", southeast: "Südosten", southwest: "Südwesten" }
    },
    pt: {
      walkOutTo: "Caminhe {d} ao ar livre até {t}", walkTo: "Caminhe {d} até {t}",
      walkAlong: "Caminhe {d} por {t}", walkThrough: "Caminhe {d} através de {t}",
      contTo: "Continue {d} até {t}", contAlong: "Continue {d} por {t}", contThrough: "Continue {d} através de {t}",
      takeUp: "Pegue {c} e suba {n} {fl}", takeDown: "Pegue {c} e desça {n} {fl}",
      takeStairsUp: "Suba {n} {fl} pelas escadas", takeStairsDown: "Desça {n} {fl} pelas escadas",
      useAccessUp: "Suba {n} {fl} (acesso entre andares)", useAccessDown: "Desça {n} {fl} (acesso entre andares)",
      goUpWalk: "Suba {n} {fl} e caminhe {d}", goDownWalk: "Desça {n} {fl} e caminhe {d}",
      goUpTo: "Suba {n} {fl} até {t}", goDownTo: "Desça {n} {fl} até {t}",
      toDest: " até {t}", cross: "Atravesse {t} ({d})", arrivedAt: "Chegou a {t}",
      goStraight: "Siga em frente {d}", turnLeftWalk: "Vire à esquerda e caminhe {d}",
      turnRightWalk: "Vire à direita e caminhe {d}", uTurnWalk: "Faça o retorno e caminhe {d}",
      turnLeftOnto: "Vire à esquerda em {t}", turnRightOnto: "Vire à direita em {t}",
      headDir: "Siga para {dir}", walkOnly: "Caminhe {d}",
      thenUp: "Depois ▲ Suba {n} {fl} até {t}", thenDown: "Depois ▼ Desça {n} {fl} até {t}",
      floorSg: "andar", floorPl: "andares", stepSg: "passo", stepPl: "passos",
      groundFloor: "Térreo", basement: "Subsolo", floor: "Andar",
      sfRampCheck: "Rampa sem degraus\u00A0✓", sfCheck: "Sem degraus\u00A0✓",
      sfLift: "Elevador acessível", sfRamp: "Rampa acessível",
      escNoSf: "Escada rolante (com degraus)", stairsNoSf: "Escadas (com degraus)",
      stairs: "Escadas", escalator: "Escada rolante", lift: "Elevador",
      followSigns: "Siga as placas locais para escadas ou elevador",
      floorChange: "Mudança de andar", finalApproach: "Trecho final",
      outFootpaths: "Calçadas externas", outWalk: "Trecho externo", sfWalkway: "Passarela acessível",
      sameFloor: "Mesmo andar do destino", destReached: "Destino alcançado",
      arrived: "Chegou", complete: "Concluído", start: "Início",
      passing: "Passando por ", pass: "Passe por ", near: "Perto de ", toward: "Em direção a ",
      boardOn: "Embarque em ", avoidLift: "Evitando elevador fora de serviço",
      viaStairs: "Por escadas", viaEsc: "Por escada rolante", viaLift: "Por elevador", via: "via ",
      outOfOrder: "Fora de serviço? Recalcular", noSfRoute: "Sem rota por elevador",
      preview: "Prévia", live: "Ativo", done: "Feito", def: "Padrão",
      enter: "Entre em ", exit: "Saia em ", outdoors: "Exterior",
      dirs: { north: "norte", south: "sul", east: "leste", west: "oeste", northeast: "nordeste", northwest: "noroeste", southeast: "sudeste", southwest: "sudoeste" }
    },
    it: {
      walkOutTo: "Cammina {d} all’esterno fino a {t}", walkTo: "Cammina {d} fino a {t}",
      walkAlong: "Cammina {d} lungo {t}", walkThrough: "Cammina {d} attraverso {t}",
      contTo: "Prosegui {d} fino a {t}", contAlong: "Prosegui {d} lungo {t}", contThrough: "Prosegui {d} attraverso {t}",
      takeUp: "Prendi {c} e sali di {n} {fl}", takeDown: "Prendi {c} e scendi di {n} {fl}",
      takeStairsUp: "Sali {n} {fl} con le scale", takeStairsDown: "Scendi {n} {fl} con le scale",
      useAccessUp: "Sali di {n} {fl} (accesso piani)", useAccessDown: "Scendi di {n} {fl} (accesso piani)",
      goUpWalk: "Sali di {n} {fl} e cammina {d}", goDownWalk: "Scendi di {n} {fl} e cammina {d}",
      goUpTo: "Sali di {n} {fl} fino a {t}", goDownTo: "Scendi di {n} {fl} fino a {t}",
      toDest: " verso {t}", cross: "Attraversa {t} ({d})", arrivedAt: "Arrivato a {t}",
      goStraight: "Vai dritto per {d}", turnLeftWalk: "Gira a sinistra e cammina {d}",
      turnRightWalk: "Gira a destra e cammina {d}", uTurnWalk: "Fai inversione e cammina {d}",
      turnLeftOnto: "Gira a sinistra su {t}", turnRightOnto: "Gira a destra su {t}",
      headDir: "Dirigiti verso {dir}", walkOnly: "Cammina {d}",
      thenUp: "Poi ▲ Sali di {n} {fl} verso {t}", thenDown: "Poi ▼ Scendi di {n} {fl} verso {t}",
      floorSg: "piano", floorPl: "piani", stepSg: "passo", stepPl: "passi",
      groundFloor: "Piano Terra", basement: "Interrato", floor: "Piano",
      sfRampCheck: "Rampa senza scalini\u00A0✓", sfCheck: "Senza scalini\u00A0✓",
      sfLift: "Ascensore accessibile", sfRamp: "Rampa accessibile",
      escNoSf: "Scala mobile (con scalini)", stairsNoSf: "Scale (con scalini)",
      stairs: "Scale", escalator: "Scala mobile", lift: "Ascensore",
      followSigns: "Segui la segnaletica locale per scale o ascensore",
      floorChange: "Cambio piano", finalApproach: "Tratto finale",
      outFootpaths: "Percorsi esterni", outWalk: "Percorso esterno", sfWalkway: "Passerella senza scalini",
      sameFloor: "Stesso piano della destinazione", destReached: "Destinazione raggiunta",
      arrived: "Arrivato", complete: "Completato", start: "Partenza",
      passing: "Passando davanti a ", pass: "Passa davanti a ", near: "Vicino a ", toward: "Verso ",
      boardOn: "Prendi al ", avoidLift: "Ascensore fuori servizio evitato",
      viaStairs: "Con scale", viaEsc: "Con scala mobile", viaLift: "Con ascensore", via: "via ",
      outOfOrder: "Fuori servizio? Ricalcola", noSfRoute: "Nessun percorso con ascensore",
      preview: "Anteprima", live: "Attivo", done: "Fatto", def: "Predefinito",
      enter: "Entra al ", exit: "Esci al ", outdoors: "Esterno",
      dirs: { north: "nord", south: "sud", east: "est", west: "ovest", northeast: "nord-est", northwest: "nord-ovest", southeast: "sud-est", southwest: "sud-ovest" }
    },
    ja: {
      walkOutTo: "{t}まで屋外を{d}歩く", walkTo: "{t}まで{d}歩く",
      walkAlong: "{t}に沿って{d}歩く", walkThrough: "{t}を通って{d}歩く",
      contTo: "{t}までそのまま{d}進む", contAlong: "{t}に沿ってそのまま{d}進む", contThrough: "{t}を通ってそのまま{d}進む",
      takeUp: "{c}で{n}{fl}上がる", takeDown: "{c}で{n}{fl}下がる",
      takeStairsUp: "階段で{n}{fl}上がる", takeStairsDown: "階段で{n}{fl}下がる",
      useAccessUp: "フロア移動で{n}{fl}上がる", useAccessDown: "フロア移動で{n}{fl}下がる",
      goUpWalk: "{n}{fl}上がり{d}歩く", goDownWalk: "{n}{fl}下がり{d}歩く",
      goUpTo: "{t}へ{n}{fl}上がる", goDownTo: "{t}へ{n}{fl}下がる",
      toDest: "（{t}へ）", cross: "{t}を渡る（{d}）", arrivedAt: "{t}に到着",
      goStraight: "{d}直進", turnLeftWalk: "左折して{d}進む",
      turnRightWalk: "右折して{d}進む", uTurnWalk: "Uターンして{d}進む",
      turnLeftOnto: "{t}へ左折", turnRightOnto: "{t}へ右折",
      headDir: "{dir}へ進む", walkOnly: "{d}歩く",
      thenUp: "次に ▲ {t}へ{n}{fl}上がる", thenDown: "次に ▼ {t}へ{n}{fl}下がる",
      floorSg: "階", floorPl: "階", stepSg: "歩", stepPl: "歩",
      groundFloor: "1階", basement: "地下", floor: "階 ",
      sfRampCheck: "段差なしスロープ\u00A0✓", sfCheck: "段差なし\u00A0✓",
      sfLift: "エレベーター（段差なし）", sfRamp: "段差なしスロープ",
      escNoSf: "エスカレーター（段差あり）", stairsNoSf: "階段（段差あり）",
      stairs: "階段", escalator: "エスカレーター", lift: "エレベーター",
      followSigns: "現地の階段・エレベーター案内に従ってください",
      floorChange: "フロア移動", finalApproach: "目的地まですぐ",
      outFootpaths: "屋外歩道", outWalk: "屋外移動", sfWalkway: "段差なし通路",
      sameFloor: "目的地と同じ階", destReached: "目的地に到着",
      arrived: "到着", complete: "完了", start: "出発",
      passing: "通過: ", pass: "通過: ", near: "近く: ", toward: "方面: ",
      boardOn: "乗車階: ", avoidLift: "休止エレベーター回避",
      viaStairs: "階段経由", viaEsc: "エスカレーター経由", viaLift: "エレベーター経由", via: "経由: ",
      outOfOrder: "故障中？別ルート検索", noSfRoute: "段差なしルートなし",
      preview: "プレビュー", live: "案内中", done: "完了", def: "標準",
      enter: "乗車 ", exit: "降車 ", outdoors: "屋外",
      dirs: { north: "北", south: "南", east: "東", west: "西", northeast: "北東", northwest: "北西", southeast: "南東", southwest: "南西" }
    },
    ko: {
      walkOutTo: "{t}까지 야외로 {d} 이동", walkTo: "{t}까지 {d} 이동",
      walkAlong: "{t} 따라 {d} 이동", walkThrough: "{t} 통과하여 {d} 이동",
      contTo: "{t}까지 계속 {d} 이동", contAlong: "{t} 따라 계속 {d} 이동", contThrough: "{t} 통과하여 계속 {d} 이동",
      takeUp: "{c} 이용 {n}{fl} 위로 이동", takeDown: "{c} 이용 {n}{fl} 아래로 이동",
      takeStairsUp: "계단으로 {n}{fl} 올라가기", takeStairsDown: "계단으로 {n}{fl} 내려가기",
      useAccessUp: "층 이동 통로로 {n}{fl} 위로", useAccessDown: "층 이동 통로로 {n}{fl} 아래로",
      goUpWalk: "{n}{fl} 위로 이동 후 {d} 걷기", goDownWalk: "{n}{fl} 아래로 이동 후 {d} 걷기",
      goUpTo: "{t}(으)로 {n}{fl} 올라가기", goDownTo: "{t}(으)로 {n}{fl} 내려가기",
      toDest: " ({t} 방향)", cross: "{t} 건너기 ({d})", arrivedAt: "{t} 도착",
      goStraight: "{d} 직진", turnLeftWalk: "좌회전 후 {d} 이동",
      turnRightWalk: "우회전 후 {d} 이동", uTurnWalk: "유턴 후 {d} 이동",
      turnLeftOnto: "{t} 방면 좌회전", turnRightOnto: "{t} 방면 우회전",
      headDir: "{dir} 방면으로 이동", walkOnly: "{d} 이동",
      thenUp: "다음 ▲ {t}까지 {n}{fl} 위로", thenDown: "다음 ▼ {t}까지 {n}{fl} 아래로",
      floorSg: "층", floorPl: "층", stepSg: "걸음", stepPl: "걸음",
      groundFloor: "1층", basement: "지하", floor: "층 ",
      sfRampCheck: "경사로(계단 없음)\u00A0✓", sfCheck: "계단 없음\u00A0✓",
      sfLift: "엘리베이터(계단 없음)", sfRamp: "경사로(계단 없음)",
      escNoSf: "에스컬레이터", stairsNoSf: "계단",
      stairs: "계단", escalator: "에스컬레이터", lift: "엘리베이터",
      followSigns: "현장 계단·엘리베이터 안내 표지판을 따르세요",
      floorChange: "층 이동", finalApproach: "목적지 부근",
      outFootpaths: "야외 보행로", outWalk: "야외 이동", sfWalkway: "계단 없는 통로",
      sameFloor: "목적지와 같은 층", destReached: "목적지 도착",
      arrived: "도착", complete: "완료", start: "출발",
      passing: "경유: ", pass: "지나기: ", near: "근처: ", toward: "방향: ",
      boardOn: "탑승 층: ", avoidLift: "고장 엘리베이터 우회 중",
      viaStairs: "계단 이용", viaEsc: "에스컬레이터 이용", viaLift: "엘리베이터 이용", via: "경유 ",
      outOfOrder: "고장? 우회 경로", noSfRoute: "엘리베이터 경로 없음",
      preview: "미리보기", live: "안내 중", done: "완료", def: "기본",
      enter: "탑승 ", exit: "하차 ", outdoors: "야외",
      dirs: { north: "북쪽", south: "남쪽", east: "동쪽", west: "서쪽", northeast: "북동쪽", northwest: "북서쪽", southeast: "남동쪽", southwest: "남서쪽" }
    },
    zh: {
      walkOutTo: "室外步行 {d} 至 {t}", walkTo: "步行 {d} 至 {t}",
      walkAlong: "沿 {t} 步行 {d}", walkThrough: "穿过 {t} 步行 {d}",
      contTo: "继续步行 {d} 至 {t}", contAlong: "沿 {t} 继续步行 {d}", contThrough: "穿过 {t} 继续步行 {d}",
      takeUp: "乘坐 {c} 上行 {n} {fl}", takeDown: "乘坐 {c} 下行 {n} {fl}",
      takeStairsUp: "走楼梯上行 {n} {fl}", takeStairsDown: "走楼梯下行 {n} {fl}",
      useAccessUp: "通过楼层通道上行 {n} {fl}", useAccessDown: "通过楼层通道下行 {n} {fl}",
      goUpWalk: "上行 {n} {fl} 并步行 {d}", goDownWalk: "下行 {n} {fl} 并步行 {d}",
      goUpTo: "上行 {n} {fl} 至 {t}", goDownTo: "下行 {n} {fl} 至 {t}",
      toDest: " 至 {t}", cross: "穿过 {t}（{d}）", arrivedAt: "已到达 {t}",
      goStraight: "直行 {d}", turnLeftWalk: "左转并步行 {d}",
      turnRightWalk: "右转并步行 {d}", uTurnWalk: "掉头并步行 {d}",
      turnLeftOnto: "左转进入 {t}", turnRightOnto: "右转进入 {t}",
      headDir: "向{dir}行走", walkOnly: "步行 {d}",
      thenUp: "然后 ▲ 上行 {n} {fl} 至 {t}", thenDown: "然后 ▼ 下行 {n} {fl} 至 {t}",
      floorSg: "层", floorPl: "层", stepSg: "步", stepPl: "步",
      groundFloor: "一层", basement: "地下", floor: "楼层 ",
      sfRampCheck: "无障碍坡道\u00A0✓", sfCheck: "无障碍\u00A0✓",
      sfLift: "无障碍电梯", sfRamp: "无障碍坡道",
      escNoSf: "扶梯（有台阶）", stairsNoSf: "楼梯（有台阶）",
      stairs: "楼梯", escalator: "扶梯", lift: "电梯",
      followSigns: "请按现场指示选择楼梯、扶梯或电梯",
      floorChange: "跨楼层", finalApproach: "即将到达",
      outFootpaths: "室外步道", outWalk: "室外步行", sfWalkway: "无障碍通道",
      sameFloor: "与目的地同层", destReached: "已抵达目的地",
      arrived: "已到达", complete: "完成", start: "起点",
      passing: "途经 ", pass: "经过 ", near: "靠近 ", toward: "前往 ",
      boardOn: "乘梯楼层 ", avoidLift: "已避开停运电梯",
      viaStairs: "走楼梯", viaEsc: "乘扶梯", viaLift: "乘电梯", via: "经由 ",
      outOfOrder: "故障？重新规划", noSfRoute: "无直梯路线",
      preview: "预览", live: "当前", done: "已完成", def: "默认",
      enter: "入口 ", exit: "出口 ", outdoors: "室外",
      dirs: { north: "北", south: "南", east: "东", west: "西", northeast: "东北", northwest: "西北", southeast: "东南", southwest: "西南" }
    },
    "zh-TW": {
      walkOutTo: "室外步行 {d} 至 {t}", walkTo: "步行 {d} 至 {t}",
      walkAlong: "沿 {t} 步行 {d}", walkThrough: "穿過 {t} 步行 {d}",
      contTo: "繼續步行 {d} 至 {t}", contAlong: "沿 {t} 繼續步行 {d}", contThrough: "穿過 {t} 繼續步行 {d}",
      takeUp: "搭乘 {c} 上行 {n} {fl}", takeDown: "搭乘 {c} 下行 {n} {fl}",
      takeStairsUp: "走樓梯上行 {n} {fl}", takeStairsDown: "走樓梯下行 {n} {fl}",
      useAccessUp: "透過樓層通道上行 {n} {fl}", useAccessDown: "透過樓層通道下行 {n} {fl}",
      goUpWalk: "上行 {n} {fl} 並步行 {d}", goDownWalk: "下行 {n} {fl} 並步行 {d}",
      goUpTo: "上行 {n} {fl} 至 {t}", goDownTo: "下行 {n} {fl} 至 {t}",
      toDest: " 至 {t}", cross: "穿過 {t}（{d}）", arrivedAt: "已抵達 {t}",
      goStraight: "直行 {d}", turnLeftWalk: "左轉並步行 {d}",
      turnRightWalk: "右轉並步行 {d}", uTurnWalk: "迴轉並步行 {d}",
      turnLeftOnto: "左轉進入 {t}", turnRightOnto: "右轉進入 {t}",
      headDir: "向{dir}行走", walkOnly: "步行 {d}",
      thenUp: "接著 ▲ 上行 {n} {fl} 至 {t}", thenDown: "接著 ▼ 下行 {n} {fl} 至 {t}",
      floorSg: "層", floorPl: "層", stepSg: "步", stepPl: "步",
      groundFloor: "一樓", basement: "地下", floor: "樓層 ",
      sfRampCheck: "無障礙坡道\u00A0✓", sfCheck: "無障礙\u00A0✓",
      sfLift: "無障礙電梯", sfRamp: "無障礙坡道",
      escNoSf: "電扶梯（有台階）", stairsNoSf: "樓梯（有台階）",
      stairs: "樓梯", escalator: "電扶梯", lift: "電梯",
      followSigns: "請依現場標示選擇樓梯、電扶梯或電梯",
      floorChange: "跨樓層", finalApproach: "即將抵達",
      outFootpaths: "室外步道", outWalk: "室外步行", sfWalkway: "無障礙通道",
      sameFloor: "與目的地同層", destReached: "已抵達目的地",
      arrived: "已抵達", complete: "完成", start: "起點",
      passing: "途經 ", pass: "經過 ", near: "靠近 ", toward: "前往 ",
      boardOn: "搭乘樓層 ", avoidLift: "已避開停用電梯",
      viaStairs: "走樓梯", viaEsc: "搭電扶梯", viaLift: "搭電梯", via: "經由 ",
      outOfOrder: "故障？重新規劃", noSfRoute: "無電梯路線",
      preview: "預覽", live: "目前", done: "已完成", def: "預設",
      enter: "入口 ", exit: "出口 ", outdoors: "室外",
      dirs: { north: "北", south: "南", east: "東", west: "西", northeast: "東北", northwest: "西北", southeast: "東南", southwest: "西南" }
    },
    ar: {
      walkOutTo: "امشِ {d} بالخارج إلى {t}", walkTo: "امشِ {d} إلى {t}",
      walkAlong: "امشِ {d} بمحاذاة {t}", walkThrough: "امشِ {d} عبر {t}",
      contTo: "تابع المشي {d} إلى {t}", contAlong: "تابع المشي {d} بمحاذاة {t}", contThrough: "تابع المشي {d} عبر {t}",
      takeUp: "استقل {c} للصعود {n} {fl}", takeDown: "استقل {c} للنزول {n} {fl}",
      takeStairsUp: "اصعد {n} {fl} عبر الدرج", takeStairsDown: "انزل {n} {fl} عبر الدرج",
      useAccessUp: "اصعد {n} {fl} (ممر الطوابق)", useAccessDown: "انزل {n} {fl} (ممر الطوابق)",
      goUpWalk: "اصعد {n} {fl} وامشِ {d}", goDownWalk: "انزل {n} {fl} وامشِ {d}",
      goUpTo: "اصعد {n} {fl} إلى {t}", goDownTo: "انزل {n} {fl} إلى {t}",
      toDest: " إلى {t}", cross: "اعبر {t} ({d})", arrivedAt: "وصلت إلى {t}",
      goStraight: "سر مباشرة {d}", turnLeftWalk: "انعطف يساراً وامشِ {d}",
      turnRightWalk: "انعطف يميناً وامشِ {d}", uTurnWalk: "استدر للخلف وامشِ {d}",
      turnLeftOnto: "انعطف يساراً نحو {t}", turnRightOnto: "انعطف يميناً نحو {t}",
      headDir: "اتجه نحو {dir}", walkOnly: "امشِ {d}",
      thenUp: "ثم ▲ اصعد {n} {fl} إلى {t}", thenDown: "ثم ▼ انزل {n} {fl} إلى {t}",
      floorSg: "طابق", floorPl: "طوابق", stepSg: "خطوة", stepPl: "خطوات",
      groundFloor: "الطابق الأرضي", basement: "القبو", floor: "الطابق",
      sfRampCheck: "منحدر بدون درج\u00A0✓", sfCheck: "بدون درج\u00A0✓",
      sfLift: "مصعد بدون درج", sfRamp: "منحدر بدون درج",
      escNoSf: "سلم كهربائي", stairsNoSf: "درج",
      stairs: "درج", escalator: "سلم كهربائي", lift: "مصعد",
      followSigns: "اتبع اللوحات الإرشادية للدرج أو المصعد",
      floorChange: "تغيير الطابق", finalApproach: "الجزء الأخير",
      outFootpaths: "ممر مشاة خارجي", outWalk: "مشي خارجي", sfWalkway: "ممر بدون درج",
      sameFloor: "نفس طابق الوجهة", destReached: "تم الوصول للوجهة",
      arrived: "وصلت", complete: "مكتمل", start: "البداية",
      passing: "مروراً بـ ", pass: "مرّ بـ ", near: "بالقرب من ", toward: "باتجاه ",
      boardOn: "اركب من ", avoidLift: "تجنب المصعد المعطل",
      viaStairs: "عبر الدرج", viaEsc: "عبر السلم الكهربائي", viaLift: "عبر المصعد", via: "عبر ",
      outOfOrder: "معطل؟ إعادة التوجيه", noSfRoute: "لا يوجد مسار بالمصعد",
      preview: "معاينة", live: "مباشر", done: "تم", def: "الافتراضي",
      fastest: "الأسرع", shortest: "الأقصر", best: "الأفضل", stepFree: "بدون درج",
      liftStairs: "مصعد + درج", liftEsc: "مصعد + سلم كهربائي",
      enter: "دخول ", exit: "خروج ", outdoors: "خارجي",
      dirs: { north: "الشمال", south: "الجنوب", east: "الشرق", west: "الغرب", northeast: "الشمال الشرقي", northwest: "الشمال الغربي", southeast: "الجنوب الشرقي", southwest: "الجنوب الغربي" }
    },
    tr: {
      walkOutTo: "{t} yönüne dışarıda {d} yürü", walkTo: "{t} yönüne {d} yürü",
      walkAlong: "{t} boyunca {d} yürü", walkThrough: "{t} içinden {d} yürü",
      contTo: "{t} yönüne {d} devam et", contAlong: "{t} boyunca {d} devam et", contThrough: "{t} içinden {d} devam et",
      takeUp: "{c} ile {n} {fl} yukarı çık", takeDown: "{c} ile {n} {fl} aşağı in",
      takeStairsUp: "Merdivenle {n} {fl} yukarı çık", takeStairsDown: "Merdivenle {n} {fl} aşağı in",
      useAccessUp: "Kat erişimiyle {n} {fl} yukarı çık", useAccessDown: "Kat erişimiyle {n} {fl} aşağı in",
      goUpWalk: "{n} {fl} çık ve {d} yürü", goDownWalk: "{n} {fl} in ve {d} yürü",
      goUpTo: "{t} için {n} {fl} yukarı çık", goDownTo: "{t} için {n} {fl} aşağı in",
      toDest: " ({t})", cross: "{t} geçişini kullan ({d})", arrivedAt: "{t} noktasına ulaştınız",
      goStraight: "{d} düz ilerle", turnLeftWalk: "Sola dön ve {d} yürü",
      turnRightWalk: "Sağa dön ve {d} yürü", uTurnWalk: "U dönüşü yap ve {d} yürü",
      turnLeftOnto: "{t} yönüne sola dön", turnRightOnto: "{t} yönüne sağa dön",
      headDir: "{dir} yönüne ilerle", walkOnly: "{d} yürü",
      thenUp: "Sonra ▲ {t} için {n} {fl} çık", thenDown: "Sonra ▼ {t} için {n} {fl} in",
      floorSg: "kat", floorPl: "kat", stepSg: "adım", stepPl: "adım",
      groundFloor: "Zemin Kat", basement: "Bodrum", floor: "Kat",
      sfRampCheck: "Basamaksız Rampa\u00A0✓", sfCheck: "Basamaksız\u00A0✓",
      sfLift: "Basamaksız Asansör", sfRamp: "Basamaksız Rampa",
      escNoSf: "Yürüyen Merdiven", stairsNoSf: "Merdiven",
      stairs: "Merdiven", escalator: "Yürüyen Merdiven", lift: "Asansör",
      followSigns: "Merdiven veya asansör için tabelaları izleyin",
      floorChange: "Kat değişimi", finalApproach: "Son bölüm",
      outFootpaths: "Dış yürüyüş yolu", outWalk: "Dış mekan yürüyüşü", sfWalkway: "Basamaksız geçit",
      sameFloor: "Hedefle aynı katta", destReached: "Hedefe ulaşıldı",
      arrived: "Ulaşıldı", complete: "Tamamlandı", start: "Başlangıç",
      passing: "Geçerek: ", pass: "Geç: ", near: "Yakın: ", toward: "Yön: ",
      boardOn: "Biniş: ", avoidLift: "Arızalı asansör atlandı",
      viaStairs: "Merdivenle", viaEsc: "Yürüyen merdivenle", viaLift: "Asansörle", via: "ile: ",
      outOfOrder: "Arızalı mı? Yeniden hesapla", noSfRoute: "Asansörlü rota yok",
      preview: "Önizleme", live: "Canlı", done: "Tamam", def: "Varsayılan",
      enter: "Giriş ", exit: "Çıkış ", outdoors: "Dış Mekan",
      dirs: { north: "kuzey", south: "güney", east: "doğu", west: "batı", northeast: "kuzeydoğu", northwest: "kuzeybatı", southeast: "güneydoğu", southwest: "güneybatı" }
    },
    id: {
      walkOutTo: "Jalan kaki {d} di luar menuju {t}", walkTo: "Jalan kaki {d} ke {t}",
      walkAlong: "Jalan kaki {d} menyusuri {t}", walkThrough: "Jalan kaki {d} melewati {t}",
      contTo: "Lanjutkan {d} ke {t}", contAlong: "Lanjutkan {d} menyusuri {t}", contThrough: "Lanjutkan {d} melewati {t}",
      takeUp: "Naik {c} {n} {fl}", takeDown: "Turun {c} {n} {fl}",
      takeStairsUp: "Naik tangga {n} {fl}", takeStairsDown: "Turun tangga {n} {fl}",
      useAccessUp: "Naik {n} {fl} (akses lantai)", useAccessDown: "Turun {n} {fl} (akses lantai)",
      goUpWalk: "Naik {n} {fl} & jalan {d}", goDownWalk: "Turun {n} {fl} & jalan {d}",
      goUpTo: "Naik {n} {fl} ke {t}", goDownTo: "Turun {n} {fl} ke {t}",
      toDest: " ke {t}", cross: "Seberangi {t} ({d})", arrivedAt: "Tiba di {t}",
      goStraight: "Jalan lurus {d}", turnLeftWalk: "Belok kiri lalu jalan {d}",
      turnRightWalk: "Belok kanan lalu jalan {d}", uTurnWalk: "Putar balik lalu jalan {d}",
      turnLeftOnto: "Belok kiri ke {t}", turnRightOnto: "Belok kanan ke {t}",
      headDir: "Menuju {dir}", walkOnly: "Jalan kaki {d}",
      thenUp: "Lalu ▲ Naik {n} {fl} ke {t}", thenDown: "Lalu ▼ Turun {n} {fl} ke {t}",
      floorSg: "lantai", floorPl: "lantai", stepSg: "langkah", stepPl: "langkah",
      groundFloor: "Lantai Dasar", basement: "Basemen", floor: "Lantai",
      sfRampCheck: "Ram Tanpa Tangga\u00A0✓", sfCheck: "Tanpa Tangga\u00A0✓",
      sfLift: "Lift Tanpa Tangga", sfRamp: "Ram Tanpa Tangga",
      escNoSf: "Eskalator (bertangga)", stairsNoSf: "Tangga",
      stairs: "Tangga", escalator: "Eskalator", lift: "Lift",
      followSigns: "Ikuti rambu lokasi untuk tangga, eskalator, atau lift",
      floorChange: "Pindah lantai", finalApproach: "Tahap akhir",
      outFootpaths: "Jalur pejalan kaki luar", outWalk: "Jalan luar ruangan", sfWalkway: "Jalur tanpa tangga",
      sameFloor: "Satu lantai dengan tujuan", destReached: "Tujuan tercapai",
      arrived: "Tiba", complete: "Selesai", start: "Mulai",
      passing: "Melewati ", pass: "Lewati ", near: "Dekat ", toward: "Menuju ",
      boardOn: "Naik di ", avoidLift: "Menghindari lift rusak",
      viaStairs: "Lewat Tangga", viaEsc: "Lewat Eskalator", viaLift: "Lewat Lift", via: "lewat ",
      outOfOrder: "Rusak? Cari rute lain", noSfRoute: "Tidak ada rute lift",
      preview: "Pratinjau", live: "Aktif", done: "Selesai", def: "Bawaan",
      enter: "Masuk ", exit: "Keluar ", outdoors: "Luar Ruangan",
      dirs: { north: "utara", south: "selatan", east: "timur", west: "barat", northeast: "timur laut", northwest: "barat laut", southeast: "tenggara", southwest: "barat daya" }
    }
  };
  // Safety messages of a route. `say` holds the translations in the order of SAFETY_PHRASES.
  const SAFETY_SAY = {
    "es": ["La ruta incluye un paso sin verificar. Sigue las señales del lugar.", "Ruta interior aproximada. Sigue las señales de los pasillos.", "Comprueba al llegar que no hay escalones", "Comprobar al llegar", "Camina por el sendero", "No hay ruta exterior para silla de ruedas. Se muestra la ruta a pie normal: atención a escalones y bordillos.", "No hay un ascensor sin escalones registrado para este cambio de planta. Compruébalo al llegar.", "Mostrar la ruta más rápida (escaleras)", "Sin escaleras no confirmado", "tiene escalones", "No se pudo comprobar si parte de la ruta es accesible. Atención a escalones y bordillos.", "Ruta bloqueada por un cierre. Sigue las señales o pregunta al personal.", "Ascensor sin escalones", "Parte del camino exterior es aproximada. Sigue las señales y las aceras.", "Entrar", "Salir"],
    "fr": ["Le trajet comprend un passage non vérifié. Suivez les panneaux sur place.", "Trajet intérieur approximatif. Suivez les panneaux des couloirs.", "Vérifiez l’accès sans marches à l’arrivée", "À vérifier sur place", "Suivez le chemin piéton", "Aucun itinéraire extérieur en fauteuil roulant. Trajet piéton normal affiché : attention aux marches et aux bordures.", "Aucun ascenseur sans marches répertorié pour ce changement d’étage. À vérifier sur place.", "Afficher le trajet le plus rapide (escaliers)", "Sans marches non confirmé", "comporte des marches", "Une partie du trajet n’a pas pu être vérifiée. Attention aux marches et aux bordures.", "Trajet bloqué par une fermeture. Suivez les panneaux ou demandez au personnel.", "Ascenseur sans marches", "Une partie du chemin extérieur est approximative. Suivez les panneaux et les trottoirs.", "Entrée", "Sortie"],
    "de": ["Die Route enthält einen ungeprüften Weg. Folgen Sie den Schildern vor Ort.", "Ungefährer Weg im Gebäude. Folgen Sie den Schildern in den Gängen.", "Stufenfreiheit vor Ort prüfen", "Vor Ort prüfen", "Dem Fußweg folgen", "Keine Rollstuhlroute im Freien verfügbar. Normaler Fußweg wird angezeigt: auf Stufen und Bordsteine achten.", "Für diesen Etagenwechsel ist kein stufenfreier Aufzug erfasst. Bitte vor Ort prüfen.", "Schnellste Route zeigen (Treppen / Rolltreppen)", "Stufenfrei nicht bestätigt", "ist nicht stufenfrei", "Ein Teil der Route konnte nicht auf Stufenfreiheit geprüft werden. Auf Stufen und Bordsteine achten.", "Route durch eine Sperrung blockiert. Folgen Sie den Schildern oder fragen Sie das Personal.", "Stufenfreier Aufzug", "Ein Teil des Weges im Freien ist ungefähr. Folgen Sie Schildern und Gehwegen.", "Eingang", "Ausgang"],
    "pt": ["A rota inclui uma passagem não verificada. Siga as placas do local.", "Caminho interno aproximado. Siga as placas dos corredores.", "Confirme na chegada se não há degraus", "Verificar na chegada", "Siga pelo caminho de pedestres", "Sem rota externa para cadeira de rodas. Mostrando o caminho a pé normal: atenção a degraus e meios-fios.", "Nenhum elevador sem degraus mapeado para esta mudança de andar. Confirme na chegada.", "Mostrar a rota mais rápida (escadas)", "Sem escadas não confirmado", "tem degraus", "Parte da rota não pôde ser verificada. Atenção a degraus e meios-fios.", "Rota bloqueada por um fechamento. Siga as placas ou pergunte à equipe.", "Elevador sem degraus", "Parte do caminho externo é aproximada. Siga as placas e as calçadas.", "Entrada", "Saída"],
    "it": ["Il percorso include un passaggio non verificato. Segui i cartelli sul posto.", "Percorso interno approssimativo. Segui i cartelli dei corridoi.", "Verifica all’arrivo l’assenza di gradini", "Verifica all’arrivo", "Segui il sentiero pedonale", "Nessun percorso esterno per sedie a rotelle. Mostrato il percorso a piedi normale: attenzione a gradini e cordoli.", "Nessun ascensore senza gradini mappato per questo cambio di piano. Verifica all’arrivo.", "Mostra il percorso più veloce (scale)", "Senza gradini non confermato", "ha gradini", "Parte del percorso non è stata verificata. Attenzione a gradini e cordoli.", "Percorso bloccato da una chiusura. Segui i cartelli o chiedi al personale.", "Ascensore senza gradini", "Parte del percorso esterno è approssimativa. Segui i cartelli e i marciapiedi.", "Entrata", "Uscita"],
    "ja": ["未確認の通路を含みます。現地の案内表示に従ってください。", "屋内経路はおおよそです。通路の案内表示に従ってください。", "段差の有無は現地で確認", "現地で確認", "歩道を進む", "車いす用の屋外ルートがありません。通常の徒歩ルートを表示しています。段差や縁石にご注意ください。", "この階の移動に段差のないエレベーターが登録されていません。現地でご確認ください。", "最短ルートを表示（階段・エスカレーター）", "段差なし未確認", "は段差があります", "ルートの一部は段差の有無を確認できませんでした。段差や縁石にご注意ください。", "閉鎖のためルートが通れません。案内表示に従うか、スタッフにお尋ねください。", "段差のないエレベーター", "屋外経路の一部はおおよそです。案内表示と歩道に従ってください。", "入る", "出る"],
    "ko": ["확인되지 않은 통로가 포함됩니다. 현장 표지를 따르세요.", "실내 경로는 대략적입니다. 복도 표지를 따르세요.", "계단 여부는 현장에서 확인", "현장에서 확인", "보행로를 따라 걷기", "휠체어용 실외 경로가 없습니다. 일반 도보 경로를 표시합니다. 계단과 턱에 주의하세요.", "이 층 이동에 계단 없는 엘리베이터가 등록되어 있지 않습니다. 현장에서 확인하세요.", "가장 빠른 경로 보기 (계단 / 에스컬레이터)", "계단 없음 미확인", "에는 계단이 있습니다", "경로 일부의 계단 여부를 확인하지 못했습니다. 계단과 턱에 주의하세요.", "폐쇄로 경로가 막혔습니다. 표지를 따르거나 직원에게 문의하세요.", "계단 없는 엘리베이터", "실외 경로 일부는 대략적입니다. 표지와 보도를 따르세요.", "들어가기", "나가기"],
    "zh": ["路线包含未经核实的通道，请按现场标识行走。", "室内路线为大致路线，请按走廊标识行走。", "到达后请确认有无台阶", "到达后确认", "沿步行道行走", "没有室外轮椅路线，显示普通步行路线，请留意台阶和路缘。", "此楼层转换没有已标注的无障碍电梯，请到达后确认。", "显示最快路线（楼梯/扶梯）", "无障碍未确认", "有台阶", "部分路线无法确认是否无障碍，请留意台阶和路缘。", "路线因关闭而受阻，请按标识行走或询问工作人员。", "无障碍电梯", "部分室外路线为大致路线，请按标识和人行道行走。", "进入", "离开"],
    "zh-TW": ["路線包含未經核實的通道，請依現場標示行走。", "室內路線為大致路線，請依走廊標示行走。", "到達後請確認有無台階", "到達後確認", "沿步行道行走", "沒有室外輪椅路線，顯示一般步行路線，請留意台階和路緣。", "此樓層轉換沒有已標註的無障礙電梯，請到達後確認。", "顯示最快路線（樓梯/手扶梯）", "無障礙未確認", "有台階", "部分路線無法確認是否無障礙，請留意台階和路緣。", "路線因關閉而受阻，請依標示行走或詢問工作人員。", "無障礙電梯", "部分室外路線為大致路線，請依標示和人行道行走。", "進入", "離開"],
    "ar": ["يتضمن المسار ممرًا غير مؤكد. اتبع اللافتات في الموقع.", "مسار داخلي تقريبي. اتبع لافتات الممرات.", "تأكد من عدم وجود درج عند الوصول", "تأكد عند الوصول", "سر على ممر المشاة", "لا يتوفر مسار خارجي للكراسي المتحركة. يظهر مسار المشي العادي، فانتبه للدرج وحواف الأرصفة.", "لا يوجد مصعد بلا درج مسجل لهذا الانتقال بين الطوابق. تأكد عند الوصول.", "عرض أسرع مسار (الدرج / السلالم المتحركة)", "المسار بلا سلالم غير مؤكد", "به درج", "تعذر التأكد من خلو جزء من المسار من الدرج. انتبه للدرج وحواف الأرصفة.", "المسار مغلق حاليًا. اتبع اللافتات أو اسأل الموظفين.", "مصعد بلا درج", "جزء من المسار الخارجي تقريبي. اتبع اللافتات والأرصفة.", "دخول", "خروج"],
    "tr": ["Rota doğrulanmamış bir geçit içeriyor. Yerindeki tabelaları izleyin.", "Yaklaşık iç mekân yolu. Koridor tabelalarını izleyin.", "Basamak olup olmadığını varışta kontrol edin", "Varışta kontrol edin", "Yaya yolunu izleyin", "Dışarıda tekerlekli sandalye rotası yok. Normal yürüyüş yolu gösteriliyor: basamak ve kaldırımlara dikkat edin.", "Bu kat değişimi için basamaksız asansör kayıtlı değil. Varışta kontrol edin.", "En hızlı rotayı göster (merdiven)", "Basamaksız erişim doğrulanmadı", "basamaklı", "Rotanın bir kısmı basamak açısından kontrol edilemedi. Basamak ve kaldırımlara dikkat edin.", "Rota bir kapanma nedeniyle engelli. Tabelaları izleyin veya personele sorun.", "Basamaksız asansör", "Dış yolun bir kısmı yaklaşık. Tabelaları ve kaldırımları izleyin.", "Giriş", "Çıkış"],
    "id": ["Rute mencakup jalan yang belum diverifikasi. Ikuti rambu di lokasi.", "Jalur dalam ruangan perkiraan. Ikuti rambu koridor.", "Pastikan tidak ada tangga saat tiba", "Periksa saat tiba", "Ikuti jalur pejalan kaki", "Tidak ada rute kursi roda di luar ruangan. Rute jalan kaki biasa ditampilkan: hati-hati tangga dan trotoar.", "Tidak ada lift bebas tangga untuk pindah lantai ini. Periksa saat tiba.", "Tampilkan rute tercepat (tangga / eskalator)", "Bebas tangga belum dipastikan", "memiliki anak tangga", "Sebagian rute tidak dapat diperiksa. Hati-hati tangga dan tepi trotoar.", "Rute terhalang penutupan. Ikuti rambu atau tanya petugas.", "Lift bebas tangga", "Sebagian jalur luar hanya perkiraan. Ikuti rambu dan trotoar.", "Masuk", "Keluar"]
  };
  Object.keys(SAFETY_SAY).forEach(function (lang) {
    if (ROUTE_DICT[lang]) ROUTE_DICT[lang].say = SAFETY_SAY[lang];
  });
  // === INDOORSTEP_I18N_ROUTE_END ===

  const SAFETY_PHRASES = [
    "Route includes an unverified walkway — follow on-site signs.",
    "Approximate indoor path — follow on-site corridor signs.",
    "Verify step-free on arrival",
    "Verify on arrival",
    "Walk along footpath",
    "Outdoor wheelchair routing unavailable; showing standard walking path — check for steps or curbs.",
    "No step-free passenger lift mapped for this floor change — verify accessible lift on arrival.",
    "Show Fastest Route (Stairs / Escalators)",
    "Step-Free Unconfirmed",
    "is marked not step-free",
    "Part of this route could not be checked for step-free access. Look out for steps and kerbs.",
    "Route blocked by active lift/corridor closure — follow on-site signage or ask venue staff.",
    "Step-free lift access",
    "Part of the outdoor path is approximate. Follow signs and pavements.",
    "Enter",
    "Exit"
  ];

  function localizeRouteText(str, langOverride) {
    if (str == null) return "";
    var raw = String(str);
    if (!raw) return "";
    var lang = normalize(langOverride) || currentLang;
    if (lang === "en" || lang === "en-US") return raw;
    var d = ROUTE_DICT[lang];
    if (!d) return raw;

    var flW = function (nStr) { return Number(nStr) <= 1 ? d.floorSg : d.floorPl; };
    var fmt = function (tpl, vars) {
      return tpl.replace(/\{(\w+)\}/g, function (_, k) { return vars[k] != null ? vars[k] : ""; });
    };
    var mapDir = function (w) {
      var k = String(w || "").toLowerCase().replace(/[^a-z]/g, "");
      return (d.dirs && d.dirs[k]) ? d.dirs[k] : w;
    };
    var locFloor = function (s) {
      return s
        .replace(/\bGround Floor\b/g, d.groundFloor)
        .replace(/\bBasement\s+([A-Z0-9.]+)/g, d.basement + " $1")
        .replace(/\bFloor\s+([A-Z0-9.]+)/g, function (_, fl) { return d.floor.endsWith(" ") ? (d.floor + fl) : (d.floor + " " + fl); });
    };

    var s = raw;
    var m;
    if (d.say) {
      var exactSay = SAFETY_PHRASES.indexOf(s.trim());
      if (exactSay >= 0) return d.say[exactSay];
      // "Enter" and "Exit" are translated only when they stand alone
      for (var si = 0; si < SAFETY_PHRASES.length - 2; si++) {
        if (s.indexOf(SAFETY_PHRASES[si]) >= 0) s = s.split(SAFETY_PHRASES[si]).join(d.say[si]);
      }
      if (s !== raw) {
        s = s.replace(/ at (.+?) — verify on arrival/g, ": $1. " + d.say[3])
          .replace(/(^|⚠ )(?:Destination|Starting point) \((.+?)\) /g, "$1$2: ");
      }
    }

    // 1. Primary step titles & maneuvers
    if ((m = s.match(/^Walk\s+(\S+\s*(?:m|km|ft|mi))\s+outdoors\s+to\s+(.+)$/i))) {
      return fmt(d.walkOutTo, { d: m[1], t: m[2] });
    }
    if ((m = s.match(/^Walk\s+(\S+\s*(?:m|km|ft|mi))\s+(to|along|through)\s+(.+)$/i))) {
      var kW = m[2].toLowerCase() === "along" ? d.walkAlong : (m[2].toLowerCase() === "through" ? d.walkThrough : d.walkTo);
      return fmt(kW, { d: m[1], t: m[3] });
    }
    if ((m = s.match(/^Continue\s+(\S+\s*(?:m|km|ft|mi))\s+(to|along|through)\s+(.+)$/i))) {
      var kC = m[2].toLowerCase() === "along" ? d.contAlong : (m[2].toLowerCase() === "through" ? d.contThrough : d.contTo);
      return fmt(kC, { d: m[1], t: m[3] });
    }
    if ((m = s.match(/^Take\s+Stairs\s+(UP|DOWN)\s+([0-9.]+)\s+floors?(?:\s+to\s+(.+))?$/i))) {
      var baseS = fmt(m[1].toUpperCase() === "UP" ? d.takeStairsUp : d.takeStairsDown, { n: m[2], fl: flW(m[2]) });
      return m[3] ? (baseS + fmt(d.toDest, { t: m[3] })) : baseS;
    }
    if ((m = s.match(/^Take\s+(.+?)\s+(UP|DOWN)\s+([0-9.]+)\s+floors?(?:\s+to\s+(.+))?$/i))) {
      var baseT = fmt(m[2].toUpperCase() === "UP" ? d.takeUp : d.takeDown, { c: m[1], n: m[3], fl: flW(m[3]) });
      return m[4] ? (baseT + fmt(d.toDest, { t: m[4] })) : baseT;
    }
    if ((m = s.match(/^Use\s+Floor\s+Access\s+(UP|DOWN)\s+([0-9.]+)\s+floors?(?:\s+to\s+(.+))?$/i))) {
      var baseU = fmt(m[1].toUpperCase() === "UP" ? d.useAccessUp : d.useAccessDown, { n: m[2], fl: flW(m[2]) });
      return m[3] ? (baseU + fmt(d.toDest, { t: m[3] })) : baseU;
    }
    if ((m = s.match(/^Go\s+(UP|DOWN)\s+([0-9.]+)\s+floors?\s*&\s*walk\s+(.+)$/i))) {
      return fmt(m[1].toUpperCase() === "UP" ? d.goUpWalk : d.goDownWalk, { n: m[2], fl: flW(m[2]), d: m[3] });
    }
    if ((m = s.match(/^Go\s+(UP|DOWN)\s+([0-9.]+)\s+floors?\s+to\s+(.+)$/i))) {
      return fmt(m[1].toUpperCase() === "UP" ? d.goUpTo : d.goDownTo, { n: m[2], fl: flW(m[2]), t: m[3] });
    }
    if ((m = s.match(/^Cross\s+(.+?)\s+\(([^)]+)\)$/i))) {
      return fmt(d.cross, { t: m[1], d: m[2] });
    }
    if ((m = s.match(/^Arrived\s+at\s+(.+)$/i))) {
      return fmt(d.arrivedAt, { t: m[1] });
    }
    if ((m = s.match(/^Go\s+straight\s+(.+)$/i))) {
      return fmt(d.goStraight, { d: m[1] });
    }
    if ((m = s.match(/^Turn\s+left\s+and\s+walk\s+(.+)$/i))) {
      return fmt(d.turnLeftWalk, { d: m[1] });
    }
    if ((m = s.match(/^Turn\s+right\s+and\s+walk\s+(.+)$/i))) {
      return fmt(d.turnRightWalk, { d: m[1] });
    }
    if ((m = s.match(/^Make\s+a\s+U-turn\s+and\s+walk\s+(.+)$/i))) {
      return fmt(d.uTurnWalk, { d: m[1] });
    }
    if ((m = s.match(/^Turn\s+(left|right)\s+onto\s+(.+)$/i))) {
      return fmt(m[1].toLowerCase() === "left" ? d.turnLeftOnto : d.turnRightOnto, { t: m[2] });
    }
    if ((m = s.match(/^Head\s+(north|south|east|west|northeast|northwest|southeast|southwest)\b(.*)$/i))) {
      return fmt(d.headDir, { dir: mapDir(m[1]) }) + (m[2] || "");
    }
    if ((m = s.match(/^Walk\s+(\S+\s*(?:m|km|ft|mi))$/i))) {
      return fmt(d.walkOnly, { d: m[1] });
    }

    // 2. Short badges & labels
    var exactMap = {
      "Start": d.start,
      "ARRIVED": d.arrived.toUpperCase(),
      "Arrived": d.arrived,
      "Complete": d.complete,
      "FINAL APPROACH": d.finalApproach.toUpperCase(),
      "Final approach": d.finalApproach,
      "Step-Free Lift": d.sfLift,
      "Step-Free Ramp": d.sfRamp,
      "Step-Free": d.stepFree || (d.sfCheck ? d.sfCheck.replace(/\s*✓$/, "") : "Step-Free"),
      "Fastest": d.fastest || (STRINGS[lang] && STRINGS[lang].btn_fastest) || "Fastest",
      "Shortest": d.shortest || "Shortest",
      "Best": d.best || "Best",
      "Lift + Stairs": d.liftStairs || (d.lift + " + " + d.stairs),
      "Lift + Escalator": d.liftEsc || (d.lift + " + " + d.escalator),
      "Escalator": d.escalator,
      "Stairs": d.stairs,
      "Outdoors": d.outdoors,
      "Preview": d.preview,
      "Live": d.live,
      "Done": d.done,
      "Default": d.def,
      "No step-free lift route": d.noSfRoute,
      "Out of order? Reroute": d.outOfOrder
    };
    if (exactMap[s]) return exactMap[s];
    if (/^via\s+/i.test(s)) {
      if (/^Via\s+Stairs\b/i.test(s)) return s.replace(/^Via\s+Stairs\b/i, d.viaStairs);
      if (/^Via\s+Escalator\b/i.test(s)) return s.replace(/^Via\s+Escalator\b/i, d.viaEsc);
      if (/^Via\s+Lift\b/i.test(s)) return s.replace(/^Via\s+Lift\b/i, d.viaLift);
      return d.via + s.slice(4);
    }

    // 3. Compound subtitles ("Floor 1 · ~45 steps · Passing Boots · Then ▲ Up 2 floors to Floor 3")
    s = s.replace(/\bThen\s+▲\s*Up\s+([0-9.]+)\s+floors?\s+to\s+([^·]+)/gi, function (_, nStr, dest) {
      return fmt(d.thenUp, { n: nStr, fl: flW(nStr), t: locFloor(dest.trim()) });
    });
    s = s.replace(/\bThen\s+▼\s*Down\s+([0-9.]+)\s+floors?\s+to\s+([^·]+)/gi, function (_, nStr, dest) {
      return fmt(d.thenDown, { n: nStr, fl: flW(nStr), t: locFloor(dest.trim()) });
    });
    s = locFloor(s);
    s = s.replace(/~(\d+)\s+steps?\b/gi, function (_, nStr) {
      var num = (lang === "ar") ? ("\u2066~" + nStr + "\u2069") : ("~" + nStr);
      return num + " " + (Number(nStr) === 1 ? d.stepSg : d.stepPl);
    });
    s = s
      .replace(/Step-Free Ramp[\u00A0 ]✓/g, d.sfRampCheck)
      .replace(/Step-Free[\u00A0 ]✓/g, d.sfCheck)
      .replace(/Escalator \(Not Step-Free\)/g, d.escNoSf)
      .replace(/Stairs \(Not Step-Free\)/g, d.stairsNoSf)
      .replace(/Follow on-site signs for stairs, escalator, or lift/g, d.followSigns)
      .replace(/\bFloor change\b/g, d.floorChange)
      .replace(/\bFinal approach\b/g, d.finalApproach)
      .replace(/\bOutdoor footpaths\b/g, d.outFootpaths)
      .replace(/\bOutdoor walk\b/g, d.outWalk)
      .replace(/\bStep-free walkway\b/g, d.sfWalkway)
      .replace(/\bSame floor as destination\b/g, d.sameFloor)
      .replace(/\bDestination reached\b/g, d.destReached)
      .replace(/\bAvoiding out-of-service lift\b/g, d.avoidLift)
      .replace(/\bArrived\b/g, d.arrived)
      .replace(/(^|[·•]\s*)Passing\s+/g, "$1" + d.passing)
      .replace(/(^|[·•]\s*)Pass\s+/g, "$1" + d.pass)
      .replace(/(^|[·•]\s*)Near\s+/g, "$1" + d.near)
      .replace(/(^|[·•]\s*)Toward\s+/g, "$1" + d.toward)
      .replace(/(^|[·•]\s*)Board on\s+/g, "$1" + d.boardOn)
      .replace(/^Enter\s+/g, d.enter)
      .replace(/→\s*Exit\s+/g, "→ " + d.exit);
    return s;
  }

  root.IndoorStepI18n = {
    LANGUAGES: LANGUAGES,
    STRINGS: STRINGS,
    ROUTE_DICT: ROUTE_DICT,
    normalize: normalize,
    detectLang: detectLang,
    getLang: getLang,
    setLang: setLang,
    registerLocalePack: registerLocalePack,
    ensureLocaleLoaded: ensureLocaleLoaded,
    getMeta: getMeta,
    isRtl: isRtl,
    getUnits: getUnits,
    getBcp47: getBcp47,
    t: t,
    applyDom: applyDom,
    onChange: onChange,
    populateSelect: populateSelect,
    speak: speak,
    stopSpeaking: stopSpeaking,
    buildGuestMessage: buildGuestMessage,
    localizeRouteText: localizeRouteText
  };
  if (currentLang && currentLang !== "en" && currentLang !== "en-US" && (!STRINGS[currentLang] || !ROUTE_DICT[currentLang])) {
    ensureLocaleLoaded(currentLang);
  }
})(typeof window !== "undefined" ? window : globalThis);
