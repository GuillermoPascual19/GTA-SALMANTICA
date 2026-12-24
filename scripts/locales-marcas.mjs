// Colores de rótulo de las cadenas más vistas. Solo el nombre con sus colores y un tipo de letra corriente: no se
// copian logotipos. Formato en src/build/rotulo.ts.
const BRANDS = [
  [/^mercadona/i, '#ffffff #00853e n^'], [/^carrefour/i, '#ffffff #1e4e9d n'], [/^dia\b/i, '#d6001c #ffffff n'], [/^lidl/i, '#0050aa #ffe500 n^'],
  [/^aldi/i, '#0a2a66 #ffffff n^'], [/^gadis/i, '#ffffff #d2232a n^'], [/^lupa/i, '#ffffff #d2232a n'], [/^froiz/i, '#ffffff #0a7a3c n^'], [/^eroski/i, '#e2231a #ffffff n^'],
  [/^el [aá]rbol/i, '#0a7a3c #ffffff n'], [/^(banco )?santander/i, '#ec0000 #ffffff p'], [/^bbva/i, '#072146 #ffffff n^'], [/caixa ?bank/i, '#ffffff #007eae p'],
  [/^(banco )?sabadell/i, '#ffffff #006dff p'], [/unicaja/i, '#ffffff #00853e p'], [/^caja rural/i, '#00784a #ffffff p'], [/^ibercaja/i, '#ffffff #0a7bc2 p'], [/^bankinter/i, '#ff7300 #ffffff p'],
  [/^ing\b/i, '#ff6200 #ffffff n^'], [/^abanca/i, '#ffffff #3a6fd8 n^'], [/^zara/i, '#ffffff #111111 s^'], [/^mango/i, '#ffffff #111111 p^'], [/^(h&m|h & m)/i, '#ffffff #cc071e n^'],
  [/^bershka/i, '#ffffff #111111 n'], [/^pull ?& ?bear/i, '#ffffff #111111 n^'], [/^stradivarius/i, '#ffffff #111111 s'], [/^massimo dutti/i, '#1a1a1a #ffffff s^'], [/^oysho/i, '#ffffff #222222 p^'],
  [/^cortefiel/i, '#ffffff #111111 p^'], [/^springfield/i, '#ffffff #111111 n^'], [/^women'?secret/i, '#ffffff #111111 p'], [/^calzedonia/i, '#ffffff #111111 s^'], [/^intimissimi/i, '#ffffff #111111 s'],
  [/^tezenis/i, '#ffffff #111111 p^'], [/^parfois/i, '#ffffff #111111 p^'], [/^primor/i, '#111111 #ffffff n^'], [/^druni/i, '#111111 #ffffff p^'], [/^sephora/i, '#111111 #ffffff p^'], [/^kiko/i, '#111111 #ffffff p^'],
  [/^misako/i, '#ffffff #111111 p^'], [/^foot locker/i, '#ffffff #cf0a2c n'], [/^jd sports/i, '#111111 #ffffff n^'], [/^sprinter/i, '#ffffff #e30613 n^'], [/^decathlon/i, '#3643ba #ffffff n^'],
  [/^scalpers/i, '#111111 #ffffff s^'], [/^silbon/i, '#1f2a3a #ffffff s^'], [/^levi'?s/i, '#c41230 #ffffff n'], [/^desigual/i, '#ffffff #111111 n'], [/^el corte ingl[eé]s/i, '#ffffff #00844a p'],
  [/^mcdonald/i, '#264f36 #ffc72c n'], [/^burger king/i, '#f5ebdc #d62300 n^'], [/^telepizza/i, '#e3001b #ffffff n'], [/^domino/i, '#006491 #ffffff n'], [/^kfc/i, '#e4002b #ffffff n^'],
  [/^(cervecer[ií]a )?100 montaditos/i, '#f1e4c4 #2f5a35 n^'], [/^tgb/i, '#1c1c1c #ffffff n^'], [/^foster/i, '#7a1f1a #ffffff n^'], [/^goiko/i, '#111111 #ffffff n^'], [/^starbucks/i, '#1e3932 #ffffff p^'],
  [/^granier/i, '#3b2a20 #f1dfb9 s^'], [/^llaollao/i, '#ffffff #9bc53d n'], [/^movistar/i, '#019df4 #ffffff p'], [/^vodafone/i, '#ffffff #e60000 p'], [/^orange/i, '#111111 #ff7900 p'], [/^yoigo/i, '#6b2fa0 #ffffff n'],
  [/^m[aá]sm[oó]vil/i, '#ffd400 #111111 n'], [/^phone house/i, '#ffffff #e3001b p'], [/^mapfre/i, '#d81e05 #ffffff p^'], [/^axa/i, '#00008f #ffffff n^'], [/^allianz/i, '#ffffff #003781 p'],
  [/^generali/i, '#ffffff #c21b17 s^'], [/^catalana/i, '#ffffff #0a5a9c p'], [/^santa ?luc[ií]a/i, '#ffffff #0a4a9c p^'], [/^ocaso/i, '#ffffff #0a6a3c p^'], [/^mutua madrile/i, '#ffffff #0a4a9c p'],
  [/^correos/i, '#ffcd00 #002e6d p'], [/^once$/i, '#0a7a3c #ffffff n^'], [/^gaes/i, '#ffffff #d6001c n^'], [/^general [oó]ptica/i, '#ffffff #003da5 p'], [/^alain afflelou/i, '#ffffff #111111 p^'],
  [/^multi[oó]pticas/i, '#ffffff #e30613 p'], [/^specsavers/i, '#00823b #ffffff n'], [/^clarel/i, '#ffffff #d6006d p'], [/^yves rocher/i, '#ffffff #0a6a3c p^'], [/^vital ?dent/i, '#ffffff #0a7bc2 p'],
  [/^casa del libro/i, '#0a6a3c #ffffff s'], [/^fnac/i, '#e1a925 #ffffff n'], [/^game\b/i, '#5a2d82 #ffffff n^'], [/^halc[oó]n viajes/i, '#ffffff #e30613 p'], [/^viajes el corte/i, '#ffffff #00844a p'],
  [/^nautalia/i, '#ffffff #e2007a p'], [/^tecnocasa/i, '#0a7a4a #ffffff p^'], [/^redpiso/i, '#e30613 #ffffff p'], [/^flying tiger|^tiger/i, '#ffffff #111111 n'], [/^ale-?hop/i, '#ffffff #111111 n^'], [/^sfera/i, '#ffffff #111111 p^'],
];
export const brandStyle = (name) => BRANDS.find(([re]) => re.test(name))?.[1] ?? null;
