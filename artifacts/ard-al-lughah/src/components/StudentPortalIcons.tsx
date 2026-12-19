export const SP_ICONS: Record<string, string> = {
  play: 'M7 4.5v15l12.5-7.5z',
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  book: 'M4 4h10a4 4 0 014 4v12H8a4 4 0 01-4-4zM8 8h6',
  file: 'M6 2h8l5 5v15H6zM14 2v5h5M9 13h6M9 17h6',
  pen: 'M4 20l4-1 11-11-3-3L5 16zM14 6l3 3',
  tg: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8zM12 11.5v1',
  ck: 'M5 4h14v17H5zM9 4V2h6v2M9 13l2 2 4-4',
  bell: 'M6 9a6 6 0 0112 0c0 6 2 7 2 7H4s2-1 2-7M10 20a2 2 0 004 0',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 21c0-4 4-6 8-6s8 2 8 6',
  ly: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5M3 17l9 5 9-5',
  ch: 'M9 6l6 6-6 6',
  menu: 'M4 6h16M4 12h16M4 18h16',
  x: 'M6 6l12 12M18 6L6 18',
  lock: 'M6 11h12v10H6zM8 11V7a4 4 0 018 0v4',
  out: 'M10 4H4v16h6M15 8l4 4-4 4M19 12H9',
  clk: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 7v5l3 2',
  dn: 'M12 4v12M7 11l5 5 5-5M5 20h14',
  sr: 'M11 4a7 7 0 100 14 7 7 0 000-14zM20 20l-4-4',
  rf: 'M20 12a8 8 0 10-3 6M20 5v7h-7',
  mo: 'M20 14A8 8 0 1110 4a7 7 0 0010 10z',
  lg: 'M12 2l2 6h6l-5 4 2 6-5-4-5 4 2-6-5-4h6z',
  cam: 'M4 8h4l2-3h4l2 3h4v11H4zM12 11a3 3 0 100 6 3 3 0 000-6z',
  key: 'M15 4a5 5 0 100 10 5 5 0 000-10zM11.5 12.5L4 20M7 17l2 2',
  tune: 'M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4',
  trophy: 'M8 4h8v5a4 4 0 01-8 0zM8 6H4v1a4 4 0 004 4M16 6h4v1a4 4 0 01-4 4M12 13v4M8 20h8M10 17h4',
  flame: 'M12 3c1 4 5 5 5 10a5 5 0 01-10 0c0-2 1-3 2-4 0 2 1 3 2 3 0-4-1-6 1-9z',
  help: 'M12 3a9 9 0 100 18 9 9 0 000-18zM9.5 9.5a2.5 2.5 0 114 2c-1 .7-1.5 1-1.5 2M12 17h.01',
  eye: 'M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 100 6 3 3 0 000-6z',
  eyeoff: 'M3 3l18 18M10.6 6.1A9.5 9.5 0 0112 6c6 0 10 6 10 6a16 16 0 01-3.2 3.8M6.4 7.6C3.7 9.4 2 12 2 12s4 7 10 7c1.5 0 2.8-.4 4-.9M9.9 9.9a3 3 0 004.2 4.2',
  check: 'M5 12l5 5 9-10',
  back: 'M20 12H5M11 6l-6 6 6 6',
  shield: 'M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4',
  bolt: 'M13 2L4 14h7l-1 8 9-12h-7z',
  sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  send: 'M21 3L3 11l7 3 3 7zM10 14l11-11',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  phone: 'M8 3h8a1 1 0 011 1v16a1 1 0 01-1 1H8a1 1 0 01-1-1V4a1 1 0 011-1zM11 18h2',
  laptop: 'M4 5h16v11H4zM2 19h20',
  cal: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  note: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3',
  timer: 'M12 5a8 8 0 100 16 8 8 0 000-16zM12 9v4l2 2M9 2h6',
  list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01',
  trash: 'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13',
};

export function SpIcon({ name, className = '' }: { name: string; className?: string }) {
  return (
    <svg className={`i ${className}`} viewBox="0 0 24 24" aria-hidden="true">
      <path d={SP_ICONS[name] ?? SP_ICONS.lg} />
    </svg>
  );
}

export function buildPalSceneSvg(gradeNum = 10): string {
  const g = gradeNum;
  const k = `pal_${g}`;
  let s = g * 13 + 3;
  const r = () => ((s = (s * 9301 + 49297) % 233280) / 233280);
  const m = g % 4;
  const M = [
    ['#0b3a52', '#f7c97a'],
    ['#0E7490', '#CFFAFE'],
    ['#164E63', '#f59e0b'],
    ['#04202a', '#0E7490'],
  ][m];
  const nt = m === 3;
  const sx = [640, 150, 500, 130][m];
  const sy = [110, 70, 120, 60][m];
  const px = (d: number, x: string) => `<g class="px" style="--dd:${d}">${x}</g>`;

  let o = `<svg class="scn" style="width:100%;height:100%;display:block;-webkit-mask-image:linear-gradient(transparent,#000 45%);mask-image:linear-gradient(transparent,#000 45%)" viewBox="0 0 800 260" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="sk${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${M[0]}"/><stop offset="1" stop-color="${M[1]}"/></linearGradient><radialGradient id="gl${k}"><stop offset="0" stop-color="#fff7c2" stop-opacity=".9"/><stop offset="1" stop-color="#fde68a" stop-opacity="0"/></radialGradient></defs><rect width="800" height="260" fill="url(#sk${k})"/>`;
  if (nt) {
    for (let i = 0; i < 55; i++) {
      o += `<circle class="tw" style="animation-delay:-${(r() * 3).toFixed(1)}s" cx="${(r() * 800) | 0}" cy="${(r() * 140) | 0}" r="${(r() * 1.3 + 0.4).toFixed(1)}" fill="#fff"/>`;
    }
  }
  let ry = '';
  for (let i = 0; i < 14; i++) ry += `<path d="M0 0L-8-190L8-190z" transform="rotate(${(i * 360) / 14})" fill="#fff"/>`;
  o += `<g transform="translate(${sx} ${sy})"><circle r="90" fill="url(#gl${k})" class="sun" opacity="${nt ? 0.25 : 0.8}"/><g class="spin" opacity="${nt ? 0 : 0.12}">${ry}</g></g>`;
  o += nt
    ? `<circle class="sun" cx="${sx}" cy="${sy}" r="22" fill="#fef3c7"/><circle cx="${sx + 9}" cy="${sy - 6}" r="19" fill="${M[0]}"/>`
    : `<circle class="sun" cx="${sx}" cy="${sy}" r="27" fill="#fef08a"/>`;
  o += `<g class="cl" opacity=".4" fill="#fff"><ellipse cx="900" cy="46" rx="56" ry="11"/><ellipse cx="934" cy="38" rx="30" ry="13"/><ellipse cx="1500" cy="92" rx="64" ry="12"/><ellipse cx="1534" cy="82" rx="34" ry="14"/><ellipse cx="2100" cy="30" rx="50" ry="9"/></g>`;
  for (let i = 0; i < 4; i++) {
    o += `<g transform="translate(0 ${(26 + i * 20 + r() * 10) | 0})"><g class="fly" style="animation-duration:${22 + i * 8}s;animation-delay:-${i * 7}s"><path d="M0 0q5-7 10 0q5-7 10 0" stroke="${nt ? '#cffafe' : '#fff'}" fill="none" stroke-width="1.5" stroke-linecap="round"/></g></g>`;
  }

  const L = ['#ead9b0', '#dfcc9f', '#d6c08f'];
  const mer = (x: number, y: number, w: number, n: number, c: string) =>
    Array.from({ length: n }, (_, i) => `<rect x="${x + i * w * 2}" y="${y}" width="${w}" height="${w}" fill="${c}"/>`).join('');
  const face = (x0: number, x1: number, sh: number) => {
    const w = x1 - x0;
    const p = w / 7;
    const aw = p * 0.56;
    let q = `<rect x="${x0}" y="-4" width="${w}" height="4" fill="#a7a39a"/><rect x="${x0}" y="-12.5" width="${w}" height="8.5" fill="#efe6cf"/><rect x="${x0}" y="-15" width="${w}" height="2.5" fill="#0a5f80"/><rect x="${x0}" y="-21.5" width="${w}" height="6.5" fill="url(#tl${k})"/><rect x="${x0}" y="-23" width="${w}" height="1.6" fill="#EAB308"/>`;
    for (let i = 0; i < 7; i++) {
      const cx = x0 + (i + 0.5) * p;
      q +=
        `<path d="M${cx - aw / 2} -5v-5.5a${aw / 2} ${aw / 2} 0 0 1 ${aw} 0v5.5z" fill="${i % 2 ? '#2a4d5e' : '#cbbf9a'}"/><path d="M${cx - aw / 2} -16.4v-2.6a${aw / 2} ${aw / 2} 0 0 1 ${aw} 0v2.6z" fill="#073f5a" stroke="#7dd3fc" stroke-width=".35"/>` +
        (i % 2 ? `<path d="M${cx - aw / 2 + 0.6} -5v-5a${aw / 2 - 0.6} ${aw / 2 - 0.6} 0 0 1 ${aw - 1.2} 0v5z" fill="#fde68a" class="tw" style="animation-delay:-${i * 0.4}s" opacity=".7"/>` : '') +
        `<rect x="${cx - 0.5}" y="-14.5" width="1" height=".8" fill="#fff" opacity=".8"/>`;
    }
    return q + `<rect x="${x0}" y="-23" width="${w}" height="23" fill="#000" opacity="${sh}"/>`;
  };
  let dr = '';
  for (let a = -78; a <= 78; a += 12) {
    const x = 20 * Math.sin((a * Math.PI) / 180);
    const ww = 3.2 * Math.cos((a * Math.PI) / 180);
    dr += `<path d="M${(x - ww / 2).toFixed(2)} -34v-6a${(ww / 2).toFixed(2)} ${(ww / 2).toFixed(2)} 0 0 1 ${ww.toFixed(2)} 0v6z" fill="#fde68a" class="tw" style="animation-delay:-${((a + 78) / 12) * 0.25}s"/>`;
  }
  let rb = '';
  for (let b = -16; b <= 16; b += 4) rb += `<path d="M${b} -46Q${b * 0.78} -62 0 -71" fill="none" stroke="#7a4f06" stroke-width=".4" opacity=".28"/>`;
  const DM = `<defs><pattern id="tl${k}" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="#0b6a8c"/><path d="M0 2.5L2.5 0L5 2.5L2.5 5z" fill="none" stroke="#38bdf8" stroke-width=".35"/><circle cx="2.5" cy="2.5" r=".5" fill="#EAB308"/></pattern><radialGradient id="dm${k}" cx=".35" cy=".3" r=".9"><stop offset="0" stop-color="#fff6b8"/><stop offset=".45" stop-color="#EAB308"/><stop offset="1" stop-color="#8a5a06"/></radialGradient><linearGradient id="dk${k}"><stop offset="0" stop-color="#000" stop-opacity=".45"/><stop offset=".3" stop-color="#000" stop-opacity="0"/><stop offset=".7" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".45"/></linearGradient><clipPath id="dc${k}"><path d="M-20 -46C-22 -60 -10 -67 0 -71 10 -67 22 -60 20 -46z"/></clipPath></defs>`;
  const dome = `${DM}<g><rect x="-125" y="0" width="250" height="8" fill="#e2d3ab"/><rect x="-125" y="7" width="250" height="1.2" fill="#b9a574"/><path d="M-27 8H27L34 22H-34z" fill="#d3c196"/>${[0, 1, 2, 3, 4, 5].map((i) => `<path d="M${-27 - i * 1.2} ${8 + i * 2.4}H${27 + i * 1.2}" stroke="#a8946a" stroke-width=".5"/>`).join('')}${[-1, 1].map((sd) => `<g transform="translate(${sd * 88} 0)">${[0, 1, 2, 3].map((i) => `<rect x="${-17 + i * 11}" y="-17" width="2.2" height="17" fill="#efe6cf"/>`).join('')}${[0, 1, 2].map((i) => `<path d="M${-14.8 + i * 11} -12a4.4 4.4 0 0 1 8.8 0v12h-8.8z" fill="#8a7a55"/><path d="M${-14.8 + i * 11} -12a4.4 4.4 0 0 1 8.8 0" fill="none" stroke="#efe6cf" stroke-width="1"/>`).join('')}<rect x="-18" y="-18.4" width="38" height="1.6" fill="#d9c9a0"/></g>`).join('')}${face(-50, -21, 0.22)}${face(21, 50, 0.1)}${face(-21, 21, 0)}<rect x="-21.6" y="-23" width="1.2" height="23" fill="#c7b98f"/><rect x="20.4" y="-23" width="1.2" height="23" fill="#c7b98f"/><path d="M-50 -23L-22 -30H22L50 -23z" fill="#8c98a0"/><path d="M-36 -26L-18 -29.5M36 -26L18 -29.5" stroke="#b9c4ca" stroke-width=".5"/><rect x="-20" y="-46" width="40" height="17" fill="url(#tl${k})"/>${dr}<rect x="-20" y="-46" width="40" height="17" fill="url(#dk${k})"/><rect x="-20.6" y="-30" width="41.2" height="1.4" fill="#EAB308"/><rect x="-20.6" y="-46.8" width="41.2" height="1.6" fill="#EAB308"/><path d="M-20 -46C-22 -60 -10 -67 0 -71 10 -67 22 -60 20 -46z" fill="url(#dm${k})"/>${rb}<g clip-path="url(#dc${k})"><ellipse class="gleam" cx="0" cy="-58" rx="5" ry="16" fill="#fff" opacity=".45" transform="rotate(18)"/></g><path d="M0 -71v-6" stroke="#EAB308" stroke-width="1.4"/><circle cy="-73" r="1.7" fill="#EAB308"/><circle cy="-76" r="1.2" fill="#fde68a"/><path d="M-2.6 -80A3.2 3.2 0 1 0 2.6 -80A2.4 2.4 0 1 1 -2.6 -80z" fill="#EAB308" class="tw" style="animation-duration:2.4s"/></g>`;

  let hs = '';
  for (let x = -6, i = 0; x < 800; x += (16 + r() * 20) | 0, i++) {
    const h = (22 + r() * 40) | 0;
    const w = (18 + r() * 16) | 0;
    const c = L[i % 3];
    hs += `<rect x="${x}" y="${204 - h}" width="${w}" height="${h + 4}" fill="${c}"/><rect x="${x + w - 4}" y="${204 - h}" width="4" height="${h + 4}" fill="#000" opacity=".1"/><rect x="${x}" y="${204 - h - 2}" width="${w}" height="2" fill="#c4ae80"/>`;
    if (i % 4 === 1) hs += `<path d="M${x + 2} ${204 - h - 2}a${w / 2 - 2} ${w / 2 - 3} 0 0 1 ${w - 4} 0z" fill="${i % 8 === 1 ? '#a3b1b8' : '#cdb98a'}"/>`;
  }
  const HS = `<g transform="translate(300 0)"><rect x="-26" y="148" width="52" height="56" fill="#e3d1a4"/><path d="M-24 148a24 22 0 0 1 48 0z" fill="#98a6ad"/><path d="M0 127v-7" stroke="#b8860b" stroke-width="1.4"/><path d="M-3.2 117.5A3.6 3.6 0 1 0 3.2 117.5A2.7 2.7 0 1 1 -3.2 117.5z" fill="#EAB308"/><rect x="28" y="166" width="22" height="38" fill="#dccb9c"/><path d="M28 166a11 10 0 0 1 22 0z" fill="#d9bf74"/><rect x="-42" y="120" width="12" height="84" fill="#d9c699"/><path d="M-42 120h12l-6-14z" fill="#b8a273"/></g>`;
  const CIT = `<g transform="translate(700 0)"><rect x="-34" y="130" width="40" height="76" fill="#e1cf9f"/><rect x="-34" y="130" width="40" height="3" fill="#bfa876"/>${mer(-34, 123, 5, 4, '#e1cf9f')}<rect x="-20" y="70" width="12" height="62" fill="#e8d8ae"/><rect x="-22" y="88" width="16" height="2.4" fill="#b5a06e"/><path d="M-22 70h16l-8-26z" fill="#9aa8ae"/><rect x="-14" y="20" width="1.6" height="26" fill="#3f3a2a"/><g transform="translate(-12.4 20)"><g class="flag"><rect width="24" height="4.4" fill="#111"/><rect y="4.4" width="24" height="4.4" fill="#fff"/><rect y="8.8" width="24" height="4.4" fill="#16a34a"/><path d="M0 0l8.4 6.6-8.4 6.6z" fill="#dc2626"/></g></g><rect x="14" y="160" width="26" height="46" fill="#d6c08f"/>${mer(14, 153, 5, 3, '#d6c08f')}</g>`;
  const AQ = `<g transform="translate(150 0)"><rect x="-90" y="156" width="180" height="50" fill="#e8d7ab"/>${Array.from({ length: 10 }, (_, i) => `<path d="M${-84 + i * 18} 206v-24a6.5 6.5 0 0 1 13 0v24z" fill="#9a845a"/>`).join('')}<rect x="-90" y="152" width="180" height="4.4" fill="#cdb98a"/><rect x="-40" y="134" width="80" height="20" fill="#e0cf9f"/><path d="M-32 134a32 30 0 0 1 64 0z" fill="#a8b6bd"/><rect x="-108" y="104" width="10" height="102" fill="#e3d2a6"/><path d="M-109 104h12l-6-26z" fill="#8aa0ab"/><rect x="100" y="120" width="9" height="86" fill="#e3d2a6"/><path d="M99 120h11l-5.5-22z" fill="#8aa0ab"/></g>`;

  const dx = 450 + (g % 3) * 40;
  o += px(0.3, `<path d="M0 170q90-34 210-18t240-6 190 6 160-10v110H0z" fill="#2d6a78" opacity=".55"/><path d="M0 188q160-40 320-14t300 0 180-14v100H0z" fill="#3a7d67" opacity=".6"/>`);
  o += px(0.8, `<g>${hs}</g>${HS}${CIT}`);
  o += px(1.1, AQ);
  o += px(1.5, `<g transform="translate(${dx} 206) scale(2.15)">${dome}</g>`);
  let t = '';
  for (let i = 0; i < 7; i++) {
    const x = 24 + i * 118 + r() * 30;
    if (Math.abs(x - dx) < 135) continue;
    if (i % 3 === 1) {
      t += `<path class="sway" d="M${x} 250C${x - 10} 222 ${x - 7} 190 ${x} 156C${x + 7} 190 ${x + 10} 222 ${x} 250z" fill="#14532d"/>`;
    } else {
      t += `<g class="sway" style="animation-duration:${5 + r() * 3}s"><path d="M${x} 254q-8-18 3-32 q-5-12 5-24" stroke="#4a3b2a" stroke-width="7" fill="none" stroke-linecap="round"/>${Array.from({ length: 9 }, (_, j) => `<ellipse cx="${x + 4 + (j - 4) * 8}" cy="${190 - Math.abs(j - 4) * 3 - (j % 2) * 5}" rx="${14 - Math.abs(j - 4)}" ry="7.5" fill="${['#6f8f5a', '#5d7d4a', '#8aa876'][j % 3]}" transform="rotate(${(j - 4) * 6} ${x + 4 + (j - 4) * 8} ${190 - Math.abs(j - 4) * 3})"/>`).join('')}</g>`;
    }
  }
  o += px(2.4, `<path d="M0 224q200-14 420-4t380-12v52H0z" fill="#b99a63"/><path d="M0 240q200-14 420-4t380-8v32H0z" fill="#8a6d3b"/>${t}`);
  return o + '</svg>';
}

export type SectionSceneKind =
  | 'courses'
  | 'foundation'
  | 'summaries'
  | 'notebook'
  | 'assess'
  | 'assign'
  | 'ann'
  | 'profile';

export function buildSectionSceneSvg(
  kind: SectionSceneKind,
  curriculum: 'pal' | 'gulf' = 'pal',
  gradeNum = 10,
): string {
  const k = `${kind}_${curriculum}_${gradeNum}`;
  const P = curriculum === 'pal';
  let sd = gradeNum * 7 + (P ? 3 : 5);
  const r = () => ((sd = (sd * 9301 + 49297) % 233280) / 233280);
  const tx = (x: number, y: number, z: number, s: string, f = '#fff', w = 800) =>
    `<text x="${x}" y="${y}" font-family="Noto Kufi Arabic,Tajawal,sans-serif" font-weight="${w}" font-size="${z}" text-anchor="middle" fill="${f}">${s}</text>`;
  const fl = (c: string, d = 4, b = 0) =>
    `<g><animateTransform attributeName="transform" type="translate" values="0 0;0 -7;0 0" dur="${d}s" begin="-${b}s" repeatCount="indefinite"/>${c}</g>`;
  const spk = (x: number, y: number, z: number, c = '#fde68a', d = 0) =>
    `<path class="tw" style="animation-delay:-${d}s" transform="translate(${x} ${y}) scale(${z})" d="M0-10C1-3 3-1 10 0 3 1 1 3 0 10-1 3-3 1-10 0-3-1-1-3 0-10z" fill="${c}"/>`;
  const chk = (x: number, y: number, q: number, c: string) =>
    `<circle cx="${x}" cy="${y}" r="${q}" fill="${c}"/><path d="M${x - q * 0.42} ${y}l${q * 0.3} ${q * 0.34} ${q * 0.56}-${q * 0.68}" stroke="#fff" stroke-width="${q * 0.24}" fill="none" stroke-linecap="round" stroke-linejoin="round"/>`;
  const sq = (x: number, y: number, n: number) => `M${x} ${y}q3-6 6 0` + 't6 0'.repeat(Math.max(0, n - 1));
  const PP = `url(#kp${k})`;
  const GD = `url(#kg${k})`;
  const SH = `filter="url(#ksh${k})"`;

  let o = `<svg class="scn k" viewBox="0 0 800 260" preserveAspectRatio="xMidYMax slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="ks${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--primary-dark)"/><stop offset="1" style="stop-color:var(--g)"/></linearGradient><linearGradient id="kp${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf5"/><stop offset="1" stop-color="#efe3c2"/></linearGradient><linearGradient id="kg${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#EAB308"/><stop offset="1" stop-color="#a16207"/></linearGradient><radialGradient id="kl${k}"><stop offset="0" stop-color="#fff7c2" stop-opacity=".8"/><stop offset="1" stop-color="#fde68a" stop-opacity="0"/></radialGradient><filter id="ksh${k}" x="-20%" y="-20%" width="140%" height="150%"><feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000" flood-opacity=".3"/></filter></defs><rect x="0" y="-100" width="800" height="360" fill="url(#ks${k})"/><circle class="sun" cx="400" cy="125" r="175" fill="url(#kl${k})"/>`;
  for (let i = 0; i < 30; i++) {
    o += `<circle class="tw" style="animation-delay:-${(r() * 3).toFixed(1)}s" cx="${(r() * 800) | 0}" cy="${(-30 + r() * 150) | 0}" r="${(r() * 1.2 + 0.5).toFixed(1)}" fill="#fff"/>`;
  }
  o += `<path d="M0 170q90-34 210-18t240-6 190 6 160-10v110H0z" fill="#2d6a78" opacity=".55"/><path d="M0 188q160-40 320-14t300 0 180-14v100H0z" fill="#3a7d67" opacity=".6"/>`;
  o += P
    ? `<g fill="#0b3a52" opacity=".4"><g transform="translate(70 214)"><rect x="-26" y="-34" width="52" height="34"/><path d="M-22-34a22 22 0 0 1 44 0z"/><rect x="30" y="-62" width="8" height="62"/><path d="M29-62h10l-5-14z"/></g><g transform="translate(735 214)"><rect x="-30" y="-26" width="60" height="26"/><path d="M-20-26a20 18 0 0 1 40 0z"/><rect x="-44" y="-52" width="8" height="52"/><path d="M-45-52h10l-5-14z"/></g></g>`
    : `<g fill="#0b3a52" opacity=".4"><rect x="40" y="120" width="18" height="94"/><rect x="62" y="150" width="14" height="64"/><rect x="26" y="170" width="12" height="44"/><path d="M42 120l7-30 7 30z"/><rect x="722" y="140" width="20" height="74"/><rect x="746" y="170" width="14" height="44"/><rect x="700" y="176" width="16" height="38"/><path d="M724 140l8-32 8 32z"/></g>`;

  const A: Record<SectionSceneKind, string> = {
    courses: `<g ${SH}><g transform="translate(222 212)"><rect x="-62" y="-22" width="124" height="22" rx="3" fill="#0f766e"/><rect x="-62" y="-22" width="124" height="5" fill="#fff" opacity=".2"/><rect x="-40" y="-14" width="56" height="3" rx="1.5" fill="#fde68a"/><rect x="54" y="-20" width="8" height="18" fill="#f6efd8"/><g transform="rotate(-2 0 -33)"><rect x="-54" y="-44" width="110" height="22" rx="3" fill="${GD}"/><rect x="-34" y="-36" width="48" height="3" rx="1.5" fill="#7a4f06"/><rect x="48" y="-42" width="8" height="18" fill="#f6efd8"/></g><g transform="rotate(3 0 -56)"><rect x="-46" y="-66" width="94" height="22" rx="3" fill="#3b5bb5"/><rect x="-26" y="-58" width="40" height="3" rx="1.5" fill="#bfdbfe"/><rect x="40" y="-64" width="8" height="18" fill="#f6efd8"/></g></g></g>
<path d="M556 198Q572 170 600 158T640 118T668 76" stroke="#fde68a" stroke-width="4" stroke-dasharray="1 10" stroke-linecap="round" fill="none"/>
<g ${SH}><g transform="translate(400 211)"><g transform="translate(0 -70)" opacity=".14">${[-50, -25, 0, 25, 50].map((a) => `<path d="M0 0L-14-130L14-130z" transform="rotate(${a})" fill="#fff"/>`).join('')}</g><path d="M-134-8Q-62-12 0 6Q62-12 134-8V3Q62 0 0 15Q-62 0-134 3Z" fill="#0b5563"/><path d="M0-4Q-62-22-124-12V-86Q-62-98 0-80Z" fill="${PP}"/><path d="M0-4Q62-22 124-12V-86Q62-98 0-80Z" fill="${PP}"/><path d="M0-80V-4" stroke="#c9b98a" stroke-width="2"/><rect x="-106" y="-72" width="52" height="7" rx="3.5" fill="var(--primary)"/>${[0, 1, 2, 3].map((i) => `<path d="M-106 ${-56 + i * 10}Q-62 ${-66 + i * 10} -16 ${-54 + i * 10}" stroke="#b6a77a" stroke-width="2.2" fill="none" opacity=".75"/>`).join('')}<circle cx="70" cy="-65" r="14" fill="${GD}"/><path d="M50-42Q70-56 108-40" stroke="#3a7d67" stroke-width="5" fill="none" stroke-linecap="round"/><path d="M42-52Q70-68 112-52" stroke="#2d6a78" stroke-width="3" fill="none" opacity=".7"/>${[0, 1].map((i) => `<path d="M42 ${-30 + i * 8}Q76 ${-39 + i * 8} 108 ${-29 + i * 8}" stroke="#b6a77a" stroke-width="2" fill="none" opacity=".7"/>`).join('')}<path d="M18-83v54l9-8 9 8v-56z" fill="#dc2626"/></g></g>
${fl(tx(330, 118, 38, 'أ', '#fde68a'), 4.2, 0)}${fl(tx(400, 86, 34, 'ب', '#fff'), 3.6, 1)}${fl(tx(472, 114, 38, 'ت', '#fde68a'), 4.6, 2)}
${[[556, 198, '#16a34a'], [600, 158, '#16a34a']].map((a) => `<g ${SH}>${chk(Number(a[0]), Number(a[1]), 18, String(a[2]))}</g>`).join('')}<g ${SH}><circle cx="640" cy="118" r="21" fill="${GD}"/><circle class="sun" cx="640" cy="118" r="21" fill="none" stroke="#fde68a" stroke-width="3"/>${tx(640, 126, 22, '٣', '#4a3206')}</g><g ${SH}><circle cx="668" cy="76" r="17" fill="#64748b"/><rect x="660" y="76" width="16" height="12" rx="3" fill="#fff"/><path d="M663 76v-5a5 5 0 0 1 10 0v5" stroke="#fff" stroke-width="3" fill="none"/></g>${spk(280, 80, 0.9)}${spk(520, 70, 0.7, '#fff', 1)}${spk(250, 150, 0.6, '#fff', 2)}`,

    foundation: `<g ${SH}>${[0, 1, 2, 3, 4].map((i) => { const x0 = 498 - 62 * i; const h = (i + 1) * 32; const y = 222 - h; const c = ['#e8d7ab', '#e0cf9f', '#d9c693', '#d2bd88', '#cbb47d'][i]; let b = ''; for (let j = 1; j < Math.ceil(h / 16); j++) { b += `<path d="M${x0} ${y + j * 16}h62" stroke="#a8946a" stroke-width="1" opacity=".5"/>`; b += `<path d="M${x0 + (j % 2 ? 20 : 42)} ${y + j * 16}v-16" stroke="#a8946a" stroke-width="1" opacity=".5"/>`; } return `<g><rect x="${x0}" y="${y}" width="62" height="${h}" fill="${c}"/>${b}<rect x="${x0}" y="${y}" width="62" height="7" fill="#fff3d0"/><rect x="${x0 + 58}" y="${y}" width="4" height="${h}" fill="#000" opacity=".12"/><circle cx="${x0 + 31}" cy="${y + 26}" r="16" fill="#0f766e"/>${tx(x0 + 31, y + 33, 22, ['أ', 'ب', 'ت', 'ث', 'ج'][i], '#fff')}</g>`; }).join('')}</g>
<g transform="translate(343 62)"><rect x="-1" y="-40" width="2.4" height="40" fill="#3f3a2a"/><g transform="translate(1 -40)"><g class="flag"><path d="M0 0h30l-8 9 8 9H0z" fill="${GD}"/></g></g></g>
${fl(`<g transform="translate(405 126)"><rect x="-13" y="-46" width="9" height="30" rx="4" fill="#EAB308" transform="translate(-6 8)"/><rect x="-8" y="-20" width="16" height="24" rx="6" fill="#0E7490"/><path d="M-6 4v16M6 4v16" stroke="#164E63" stroke-width="5" stroke-linecap="round"/><circle cx="0" cy="-30" r="10" fill="#f1c27d"/><path d="M-10-31a10 10 0 0 1 20 0c-4-6-14-6-20 0z" fill="#3b2a1a"/><path d="M8-14l12-14" stroke="#f1c27d" stroke-width="5" stroke-linecap="round"/><rect x="14" y="-44" width="14" height="18" rx="2" fill="#dc2626" transform="rotate(14 20 -35)"/></g>`, 3.2)}
<g ${SH}><g transform="translate(220 222)"><rect x="-34" y="-14" width="30" height="14" rx="2" fill="#c2693d"/><rect x="2" y="-14" width="30" height="14" rx="2" fill="#b85a30"/><rect x="-16" y="-28" width="30" height="14" rx="2" fill="#d27a4a"/><path d="M40-8l14-26" stroke="#8a6d3b" stroke-width="5" stroke-linecap="round"/><path d="M46-30l18 4-6 10z" fill="#94a3b8"/></g></g>
<g transform="translate(618 222)"><path d="M-14 0h28l-4-20h-20z" fill="#c2693d"/><g class="sway"><path d="M0-20V-62" stroke="#3a7d67" stroke-width="4" fill="none"/><path d="M0-40C-22-44-26-62-26-62S-4-62 0-40z" fill="#4ade80"/><path d="M0-52C22-56 26-74 26-74S4-74 0-52z" fill="#22c55e"/><path d="M0-62C-6-72 0-84 0-84S8-72 0-62z" fill="#86efac"/></g></g>${fl(tx(280, 112, 26, 'ا', '#fde68a'), 3.8, 1)}${fl(tx(540, 60, 24, 'د', '#fff'), 4.4, 2)}${spk(260, 80, 0.8)}${spk(560, 110, 0.7, '#fff', 1)}`,

    summaries: `<path d="M400 128L310 86M400 128L310 176M400 128L492 86M400 128L492 176" stroke="#fde68a" stroke-width="3.5" stroke-linecap="round" opacity=".9"/><g ${SH}>${[[310, 86, 'نحو', '#0E7490'], [310, 176, 'بلاغة', '#b45309'], [492, 86, 'أدب', '#3b5bb5'], [492, 176, 'إملاء', '#0f766e']].map((a) => `<rect x="${Number(a[0]) - 40}" y="${Number(a[1]) - 15}" width="80" height="30" rx="15" fill="#fff"/><rect x="${Number(a[0]) - 40}" y="${Number(a[1]) - 15}" width="80" height="30" rx="15" fill="none" stroke="${a[3]}" stroke-width="3"/>${tx(Number(a[0]), Number(a[1]) + 6, 16, String(a[2]), String(a[3]))}`).join('')}<circle cx="400" cy="128" r="36" fill="${GD}"/>${tx(400, 135, 20, 'ملخص', '#4a3206')}</g>
${fl(`<g ${SH}><circle cx="400" cy="52" r="15" fill="#fef08a"/><path d="M393 65h14v8h-14z" fill="#94a3b8"/><path d="M394 52l4 8h4l4-8" stroke="#a16207" stroke-width="2" fill="none"/></g><g stroke="#fde68a" stroke-width="3" stroke-linecap="round"><path d="M400 24v-8M378 32l-6-6M422 32l6-6M370 52h-8M430 52h8"/></g>`, 3.6)}
<g ${SH}>${[[-16, '#fff', '#0E7490'], [0, '#fff', '#b45309'], [16, '#fff', '#16a34a']].map((a) => `<g transform="translate(232 222) rotate(${a[0]})"><rect x="-36" y="-104" width="72" height="104" rx="8" fill="${a[1]}"/><rect x="-36" y="-104" width="72" height="26" rx="8" fill="${a[2]}"/><rect x="-36" y="-88" width="72" height="10" fill="${a[2]}"/></g>`).join('')}${tx(232, 192, 40, '؟', '#0E7490')}</g>
<g ${SH}><g transform="translate(578 222)"><rect x="-50" y="-136" width="100" height="136" rx="6" fill="${PP}"/><rect x="-50" y="-136" width="100" height="22" rx="6" fill="#0E7490"/><rect x="-50" y="-124" width="100" height="10" fill="#0E7490"/>${[0, 1, 2].map((i) => `<rect x="-38" y="${-98 + i * 26}" width="12" height="12" rx="3" fill="none" stroke="#0E7490" stroke-width="2.5"/><rect x="-18" y="${-96 + i * 26}" width="${52 - i * 8}" height="5" rx="2.5" fill="#94a3b8"/><rect x="-18" y="${-86 + i * 26}" width="${34 - i * 4}" height="4" rx="2" fill="#cbd5e1"/>`).join('')}<path d="M-35-92l4 5 8-10" stroke="#16a34a" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/><rect x="26" y="-30" width="34" height="18" rx="5" fill="#dc2626"/>${tx(43, -17, 12, 'PDF', '#fff', 900)}</g></g>${spk(255, 70, 0.8)}${spk(545, 60, 0.7, '#fff', 1)}`,

    notebook: `<g ${SH}><g transform="translate(400 148) rotate(-4)"><rect x="-122" y="-86" width="244" height="172" rx="10" fill="#164E63"/><rect x="-116" y="-80" width="112" height="160" rx="6" fill="${PP}"/><rect x="4" y="-80" width="112" height="160" rx="6" fill="${PP}"/>${[-70, -52, -34, -16, 2, 20].map((y, i) => `<path d="${sq(-102, y + 18, [14, 16, 12, 15, 9, 13][i])}" stroke="#0E7490" stroke-width="2" fill="none" stroke-linecap="round" opacity=".85"/>`).join('')}${[-70, -52, -34, -16, 2, 20].map((y, i) => `<path d="${sq(16, y + 18, [13, 15, 16, 10, 14, 8][i])}" stroke="#0E7490" stroke-width="2" fill="none" stroke-linecap="round" opacity=".85"/>`).join('')}<path d="M14 60h90" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round"/>${Array.from({ length: 9 }, (_, i) => `<rect x="-5" y="${-74 + i * 18}" width="10" height="7" rx="3.5" fill="#cbd5e1"/>`).join('')}</g></g>
<g ${SH}><g transform="translate(212 160) rotate(-8)"><rect x="-36" y="-66" width="72" height="132" rx="13" fill="#1e293b"/><rect x="-30" y="-56" width="60" height="108" rx="7" fill="#0b3a52"/><rect x="-20" y="-30" width="40" height="46" rx="3" fill="${PP}"/>${[0, 1, 2, 3].map((i) => `<path d="${sq(-15, -18 + i * 9, 5)}" stroke="#0E7490" stroke-width="1.4" fill="none"/>`).join('')}<path d="M-26-50v-6h6M26-50v-6h-6M-26 46v6h6M26 46v6h-6" stroke="#fde68a" stroke-width="2.4" fill="none" transform="translate(0 4)"/><circle cx="0" cy="58" r="4" fill="#fff" opacity=".8"/><circle cx="0" cy="-60" r="2.4" fill="#64748b"/></g></g>
<path d="M246 96L320 66V150L246 118Z" fill="#fff" opacity=".1"/>${spk(250, 96, 1.5, '#fff', 0)}
<g ${SH}><g transform="translate(528 196) rotate(40)"><rect x="-7" y="-92" width="14" height="12" rx="2" fill="#f472b6"/><rect x="-7" y="-82" width="14" height="4" fill="#cbd5e1"/><rect x="-7" y="-78" width="14" height="68" fill="${GD}"/><path d="M-7-10L7-10L0 12z" fill="#f3d9a4"/><path d="M-2.4 3.2L2.4 3.2L0 12z" fill="#333"/></g></g>
${fl(`<g ${SH}><circle cx="565" cy="66" r="28" fill="${GD}"/><circle cx="565" cy="66" r="22" fill="none" stroke="#fff" stroke-width="2" opacity=".6"/>${tx(565, 73, 18, '٩/١٠', '#4a3206')}</g>`, 3.4)}${spk(460, 40, 0.8)}${spk(300, 40, 0.7, '#fff', 1)}`,

    assess: `<g ${SH}><g transform="translate(305 50)"><rect width="172" height="174" rx="10" fill="${PP}"/><rect width="172" height="32" rx="10" fill="#0E7490"/><rect y="20" width="172" height="12" fill="#0E7490"/>${tx(86, 22, 15, 'اختبار تفاعلي', '#fff')}${[0, 1, 2].map((i) => `<circle cx="152" cy="${56 + i * 42}" r="9" fill="#164E63"/>${tx(152, 61 + i * 42, 12, ['١', '٢', '٣'][i], '#fff')}<rect x="30" y="${50 + i * 42}" width="${86 - i * 10}" height="6" rx="3" fill="#94a3b8"/>${[0, 1, 2, 3].map((j) => `<circle cx="${36 + j * 26}" cy="${74 + i * 42}" r="7" fill="${(i + j) % 4 === 1 ? '#16a34a' : 'none'}" stroke="${(i + j) % 4 === 1 ? '#16a34a' : '#94a3b8'}" stroke-width="2"/>`).join('')}`).join('')}</g></g>
${fl(`<g ${SH}><circle cx="477" cy="62" r="30" fill="${GD}"/>${tx(477, 72, 22, '٨٠٪', '#4a3206')}</g>`, 3.4)}
<g ${SH}><g transform="translate(212 222)"><rect x="-28" y="-12" width="56" height="12" rx="3" fill="#7a4f06"/><rect x="-24" y="-24" width="48" height="12" rx="3" fill="${GD}"/><rect x="-6" y="-44" width="12" height="20" fill="#d4a017"/><path d="M-32-100h64v32a32 32 0 0 1-64 0z" fill="${GD}"/><path d="M-32-90a18 18 0 0 0 0 30M32-90a18 18 0 0 1 0 30" stroke="#d4a017" stroke-width="6" fill="none" stroke-linecap="round"/><path d="M-20-96v36" stroke="#fff" stroke-width="5" opacity=".35" stroke-linecap="round"/><path class="tw" d="M0-88l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#fff"/></g></g>
<g ${SH}><g transform="translate(594 150)"><rect x="-8" y="-62" width="16" height="12" rx="3" fill="#94a3b8"/><rect x="34" y="-44" width="12" height="9" rx="3" fill="#94a3b8" transform="rotate(40 40 -40)"/><circle r="50" fill="${GD}"/><circle r="40" fill="#fff"/>${Array.from({ length: 12 }, (_, i) => `<path d="M0-40v${i % 3 ? 5 : 9}" stroke="#164E63" stroke-width="${i % 3 ? 2 : 3}" stroke-linecap="round" transform="rotate(${i * 30})"/>`).join('')}<path d="M0 0L0-34A34 34 0 0 1 29-17z" fill="#dc2626" opacity=".18"/><g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="8s" repeatCount="indefinite"/><path d="M0 8V-32" stroke="#dc2626" stroke-width="3.5" stroke-linecap="round"/></g><circle r="5" fill="#164E63"/>${tx(0, 28, 13, '٥ د', '#164E63')}</g></g>${spk(280, 60, 0.8)}${spk(540, 40, 0.7, '#fff', 1)}${spk(250, 120, 0.6, '#fff', 2)}`,

    assign: `<g ${SH}><g transform="translate(400 222) scale(.94)"><rect x="-84" y="-184" width="168" height="184" rx="12" fill="#8a6d3b"/><rect x="-70" y="-168" width="140" height="154" rx="5" fill="${PP}"/><rect x="-28" y="-194" width="56" height="26" rx="7" fill="#cbd5e1"/><circle cx="0" cy="-184" r="5" fill="#64748b"/>${[0, 1, 2, 3].map((i) => `<rect x="-56" y="${-146 + i * 34}" width="20" height="20" rx="5" fill="${i < 2 ? '#16a34a' : 'none'}" stroke="${i < 2 ? '#16a34a' : '#94a3b8'}" stroke-width="3"/>${i < 2 ? `<path d="M-52 ${-136 + i * 34}l5 6 9-11" stroke="#fff" stroke-width="3.4" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<rect x="-26" y="${-144 + i * 34}" width="${74 - i * 8}" height="7" rx="3.5" fill="#94a3b8"/><rect x="-26" y="${-132 + i * 34}" width="${48 - i * 5}" height="5" rx="2.5" fill="#cbd5e1"/>`).join('')}</g></g>
<g ${SH}><g transform="translate(582 90)"><rect width="106" height="118" rx="10" fill="#fff"/><path d="M0 32V10a10 10 0 0 1 10-10h86a10 10 0 0 1 10 10v22z" fill="#dc2626"/>${tx(53, 23, 14, 'موعد التسليم', '#fff')}<rect x="24" y="-8" width="8" height="18" rx="4" fill="#64748b"/><rect x="74" y="-8" width="8" height="18" rx="4" fill="#64748b"/>${[0, 1, 2].map((i) => [0, 1, 2, 3].map((j) => `<rect x="${12 + j * 22}" y="${42 + i * 24}" width="16" height="16" rx="4" fill="${i === 1 && j === 2 ? '#EAB308' : '#e2e8f0'}"/>`).join('')).join('')}${tx(64, 83, 12, '٤', '#4a3206')}</g></g>
<g ${SH}><g transform="translate(212 194)"><circle cx="-24" cy="-32" r="11" fill="#64748b"/><circle cx="24" cy="-32" r="11" fill="#64748b"/><path d="M-30 30l-8 12M30 30l8 12" stroke="#64748b" stroke-width="6" stroke-linecap="round"/><circle r="36" fill="${GD}"/><circle r="28" fill="#fff"/>${Array.from({ length: 12 }, (_, i) => `<path d="M0-28v${i % 3 ? 3 : 6}" stroke="#164E63" stroke-width="2" transform="rotate(${i * 30})"/>`).join('')}<path d="M0 0V-20" stroke="#164E63" stroke-width="3.4" stroke-linecap="round"/><g><animateTransform attributeName="transform" type="rotate" from="0" to="360" dur="12s" repeatCount="indefinite"/><path d="M0 0L0 -24" stroke="#dc2626" stroke-width="2.4" stroke-linecap="round"/></g><path d="M0 0L14 8" stroke="#164E63" stroke-width="3.4" stroke-linecap="round"/><circle r="3.4" fill="#164E63"/></g></g>${spk(290, 60, 0.8)}${spk(520, 50, 0.7, '#fff', 1)}${spk(700, 70, 0.6, '#fde68a', 2)}`,

    ann: `<g ${SH}><g transform="translate(326 134) rotate(-12)"><path d="M-78-54L10-24V24L-78 54z" fill="${GD}"/><path d="M-60-40L-52 34" stroke="#fff" stroke-width="5" opacity=".35" stroke-linecap="round"/><ellipse cx="-78" rx="11" ry="54" fill="#fde68a" stroke="#d4a017" stroke-width="3"/><rect x="8" y="-28" width="26" height="56" rx="9" fill="#0f766e"/><rect x="-12" y="20" width="20" height="38" rx="7" fill="#164E63" transform="rotate(14 -2 20)"/></g></g>
${[0, 1, 2].map((i) => `<path class="tw" style="animation-delay:-${i * 0.5}s" d="M${222 - i * 22} ${112 - i * 12}Q${206 - i * 22} 150 ${222 - i * 22} ${188 + i * 12}" stroke="#fff" stroke-width="${5 - i}" fill="none" stroke-linecap="round"/>`).join('')}
<g ${SH}><g transform="translate(476 62)"><rect width="176" height="148" rx="12" fill="#8a6d3b"/><rect x="9" y="9" width="158" height="130" rx="6" fill="#d9a867"/><g transform="rotate(-4 50 50)"><rect x="18" y="20" width="62" height="54" rx="3" fill="#fde68a"/><rect x="26" y="34" width="44" height="5" rx="2.5" fill="#a16207" opacity=".6"/><rect x="26" y="46" width="34" height="5" rx="2.5" fill="#a16207" opacity=".4"/><circle cx="49" cy="20" r="5" fill="#dc2626"/></g><g transform="rotate(5 120 44)"><rect x="96" y="18" width="58" height="50" rx="3" fill="#fbcfe8"/><rect x="104" y="32" width="40" height="5" rx="2.5" fill="#9d174d" opacity=".5"/><rect x="104" y="44" width="28" height="5" rx="2.5" fill="#9d174d" opacity=".35"/><circle cx="125" cy="18" r="5" fill="#2563eb"/></g><g transform="rotate(3 50 106)"><rect x="20" y="82" width="68" height="46" rx="3" fill="#bae6fd"/><rect x="28" y="96" width="46" height="5" rx="2.5" fill="#0369a1" opacity=".5"/><rect x="28" y="108" width="30" height="5" rx="2.5" fill="#0369a1" opacity=".35"/><circle cx="54" cy="82" r="5" fill="#16a34a"/></g><g transform="rotate(-3 128 104)"><rect x="104" y="78" width="52" height="52" rx="3" fill="#fff"/>${tx(130, 118, 36, '!', '#dc2626', 900)}<circle cx="130" cy="78" r="5" fill="#EAB308"/></g></g></g>
<g transform="translate(405 66)"><g><animateTransform attributeName="transform" type="rotate" values="-12 0 -22;12 0 -22;-12 0 -22" dur="2.4s" repeatCount="indefinite"/><g ${SH}><path d="M-17 12C-17-6-10-22 0-22S17-6 17 12L24 19H-24z" fill="${GD}"/><circle cy="-24" r="4" fill="#d4a017"/><circle cy="24" r="5" fill="#a16207"/></g></g><circle cx="16" cy="-14" r="10" fill="#dc2626"/>${tx(16, -10, 12, '٣', '#fff', 900)}</g>${spk(270, 60, 0.8)}${spk(680, 70, 0.7, '#fff', 1)}${spk(450, 200, 0.6, '#fde68a', 2)}`,

    profile: `<g ${SH}><g transform="translate(400 150) rotate(-3)"><rect x="-124" y="-76" width="248" height="152" rx="16" fill="${PP}"/><rect x="-124" y="-76" width="248" height="38" rx="16" fill="var(--primary)"/><rect x="-124" y="-56" width="248" height="18" fill="var(--primary)"/><circle cx="104" cy="-57" r="10" fill="${GD}"/>${tx(40, -50, 15, 'بطاقة الطالب', '#fff')}<circle cx="72" cy="8" r="34" fill="#cfeffa" stroke="#EAB308" stroke-width="4"/><circle cx="72" cy="-2" r="12" fill="#f1c27d"/><path d="M52 34a20 16 0 0 1 40 0a34 34 0 0 1-40 0z" fill="#0E7490"/><path d="M60-4a12 12 0 0 1 24 0c-6-6-18-6-24 0z" fill="#3b2a1a"/><rect x="-104" y="-14" width="110" height="9" rx="4.5" fill="#164E63"/><rect x="-104" y="6" width="84" height="7" rx="3.5" fill="#94a3b8"/><rect x="-104" y="24" width="96" height="7" rx="3.5" fill="#cbd5e1"/><rect x="-104" y="46" width="52" height="18" rx="9" fill="${GD}"/>${Array.from({ length: 14 }, (_, i) => `<rect x="${-34 + i * 5}" y="46" width="${i % 3 ? 2 : 3.4}" height="18" fill="#164E63" opacity=".7"/>`).join('')}</g></g>
<g ${SH}><g transform="translate(224 176)"><path d="M0-62L40-48V-8C40 24 20 42 0 52-20 42-40 24-40-8V-48z" fill="${GD}"/><path d="M0-52L32-41V-8C32 18 16 33 0 42-16 33-32 18-32-8V-41z" fill="#0f766e"/><rect x="-14" y="-12" width="28" height="22" rx="5" fill="#fff"/><path d="M-8-12v-8a8 8 0 0 1 16 0v8" stroke="#fff" stroke-width="5" fill="none"/><circle cy="-2" r="4" fill="#0f766e"/></g></g>
<g ${SH}><g transform="translate(590 164) rotate(6)"><rect x="-32" y="-58" width="64" height="116" rx="12" fill="#1e293b"/><rect x="-26" y="-48" width="52" height="96" rx="6" fill="#fff"/><circle cy="-26" r="10" fill="#cfeffa"/><rect x="-18" y="-8" width="36" height="9" rx="4.5" fill="#e2e8f0"/><rect x="-18" y="8" width="36" height="9" rx="4.5" fill="#e2e8f0"/><rect x="-18" y="24" width="36" height="12" rx="6" fill="${GD}"/></g><g transform="translate(618 128)"><circle r="17" fill="${GD}"/><path d="M-6 6l1-5 9-9 4 4-9 9z" fill="#4a3206"/></g></g>
${fl(`<g ${SH}><g transform="translate(486 66) rotate(12)"><path d="M0-15L36 0 0 15-36 0z" fill="#1e293b"/><path d="M-20 8v12c10 8 30 8 40 0V8L0 16z" fill="#334155"/><path d="M36 0v18" stroke="#EAB308" stroke-width="3"/><circle cx="36" cy="20" r="4" fill="#EAB308"/></g></g>`, 3.6)}${spk(280, 70, 0.8)}${spk(670, 70, 0.7, '#fff', 1)}${spk(430, 36, 0.6, '#fde68a', 2)}`,
  };

  o += A[kind] || '';
  o += `<path d="M0 224q200-14 420-4t380-12v52H0z" fill="#b99a63"/><path d="M0 240q200-14 420-4t380-8v32H0z" fill="#8a6d3b"/>`;
  for (let i = 0; i < 26; i++) {
    const x = r() * 800;
    const y = 238 + r() * 16;
    o += P
      ? `<g class="sway" style="animation-duration:${3 + r() * 2}s"><path d="M${x} ${y + 9}v-8" stroke="#14532d" stroke-width="1.1"/><path d="M${x - 3.4} ${y}a3.4 3.4 0 0 1 6.8 0 3.4 3.4 0 0 1-6.8 0z" fill="#dc2626"/><circle cx="${x}" cy="${y}" r="1.1" fill="#111"/></g>`
      : `<circle class="tw" style="animation-delay:-${(r() * 3).toFixed(1)}s" cx="${x}" cy="${y}" r="1.6" fill="#fde68a"/>`;
  }
  return o + '</svg>';
}

export function detectStudentSectionKind(pathname: string): SectionSceneKind {
  const p = String(pathname || '').toLowerCase();
  if (p.includes('/summaries')) return 'summaries';
  if (p.includes('/notebook')) return 'notebook';
  if (p.includes('/assessments')) return 'assess';
  if (p.includes('/assignments')) return 'assign';
  if (p.includes('/announcements')) return 'ann';
  if (p.includes('/profile')) return 'profile';
  if (p.includes('/foundation')) return 'foundation';
  return 'courses';
}

export function gradeNumberFromLabel(grade?: string): number {
  const g = String(grade ?? '');
  if (g.includes('سابع') || g.includes('7')) return 7;
  if (g.includes('ثامن') || g.includes('8')) return 8;
  if (g.includes('تاسع') || g.includes('9')) return 9;
  if (g.includes('عاشر') || g.includes('10')) return 10;
  if (g.includes('حادي عشر') || g.includes('11')) return 11;
  if (g.includes('ثاني عشر') || g.includes('12')) return 12;
  return 10;
}

export function buildLessonArtSvg(index: number, lessonType?: string): string {
  const lt = String(lessonType || '');
  let t = index % 5;
  if (lt.includes('نص') || lt.includes('مطالعة')) t = 0;
  else if (lt.includes('قاعد') || lt.includes('نحو') || lt.includes('إعراب')) t = 1;
  else if (lt.includes('بلاغ') || lt.includes('بيان') || lt.includes('شعر')) t = 2;
  else if (lt.includes('تعبير') || lt.includes('كتاب') || lt.includes('دفتر')) t = 3;
  else if (lt.includes('تدريب') || lt.includes('تطبيق') || lt.includes('اختبار')) t = 4;

  const LCOL = [
    ['#0E7490', '#22d3ee'],
    ['#b45309', '#fbbf24'],
    ['#3b5bb5', '#93c5fd'],
    ['#0f766e', '#5eead4'],
    ['#9d174d', '#f9a8d4'],
  ];
  const k = `la_${t}_${index}`;
  const c = LCOL[(t + index) % 5];
  let o = `<svg viewBox="0 0 320 200" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="la${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset="1" stop-color="#164E63"/></linearGradient><radialGradient id="lg${k}"><stop offset="0" stop-color="${c[1]}" stop-opacity=".7"/><stop offset="1" stop-color="${c[1]}" stop-opacity="0"/></radialGradient><linearGradient id="lp${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fffdf5"/><stop offset="1" stop-color="#efe3c2"/></linearGradient><linearGradient id="ld${k}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#fff3b0"/><stop offset=".5" stop-color="#EAB308"/><stop offset="1" stop-color="#a16207"/></linearGradient><pattern id="lw${k}" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M20 4L36 20 20 36 4 20z" fill="none" stroke="#fff" stroke-width="1" opacity=".14"/><circle cx="20" cy="20" r="3" fill="none" stroke="#fff" opacity=".14"/></pattern></defs><rect width="320" height="200" fill="url(#la${k})"/><rect width="320" height="200" fill="url(#lw${k})"/><circle cx="160" cy="100" r="120" fill="url(#lg${k})"/><path d="M0 168q80-26 170-8t150-8v48H0z" fill="#fff" opacity=".12"/><path d="M0 182q100-22 200-6t120-4v28H0z" fill="#000" opacity=".16"/><g transform="translate(160 112)">`;
  if (t === 0) {
    o += `<path d="M0 50Q-50 36-92 44V-34Q-50-44 0-26Z" fill="url(#lp${k})"/><path d="M0 50Q50 36 92 44V-34Q50-44 0-26Z" fill="url(#lp${k})"/><path d="M0-26V50" stroke="#c9b98a" stroke-width="2"/>${[0, 1, 2, 3].map((j) => `<path d="M-80 ${-18 + j * 13}Q-44 ${-26 + j * 13} -10 ${-14 + j * 13}" stroke="#b6a77a" stroke-width="2.4" fill="none"/><path d="M10 ${-14 + j * 13}Q44 ${-26 + j * 13} 80 ${-18 + j * 13}" stroke="#b6a77a" stroke-width="2.4" fill="none"/>`).join('')}<path d="M14-30v34l7-5 7 5v-36z" fill="#dc2626"/>`;
  } else if (t === 1) {
    o += `<rect x="-84" y="-52" width="168" height="108" rx="14" fill="url(#lp${k})"/><rect x="-84" y="-52" width="168" height="26" rx="14" fill="${c[0]}"/><rect x="-84" y="-38" width="168" height="12" fill="${c[0]}"/><text y="-33" font-family="Noto Kufi Arabic,Tajawal" font-weight="700" font-size="15" text-anchor="middle" fill="#fff">القاعدة</text><text y="14" font-family="Amiri,serif" font-weight="700" font-size="34" text-anchor="middle" fill="#164E63">جاءَ <tspan fill="#dc2626">مُسرعاً</tspan></text><path d="M-6 26H70" stroke="#dc2626" stroke-width="4" stroke-linecap="round"/><rect x="-66" y="34" width="60" height="6" rx="3" fill="#cbd5e1"/>`;
  } else if (t === 2) {
    o += `<circle r="62" fill="#fff" opacity=".14"/><text y="34" font-family="Amiri,serif" font-weight="700" font-size="120" text-anchor="middle" fill="url(#ld${k})">”</text><g transform="translate(46 -8) rotate(35)"><path d="M0 0C-20-20-16-46 6-64 4-44 12-24 0 0z" fill="#fff"/><path d="M0 0L-4 24" stroke="#fde68a" stroke-width="3" stroke-linecap="round"/></g><path class="tw" d="M-60-30l5 11 12 1-9 8 3 12-11-6-11 6 3-12-9-8 12-1z" fill="#fde68a"/>`;
  } else if (t === 3) {
    o += `<rect x="-62" y="-60" width="124" height="116" rx="8" fill="url(#lp${k})" transform="rotate(-4)"/>${[0, 1, 2, 3, 4].map((j) => `<path d="M-44 ${-34 + j * 16}q4-6 8 0t8 0t8 0t8 0t8 0t8 0${j % 2 ? '' : 't8 0 t8 0'}" stroke="${c[0]}" stroke-width="2.2" fill="none" stroke-linecap="round" transform="rotate(-4)"/>`).join('')}<g transform="translate(52 24) rotate(40)"><rect x="-8" y="-70" width="16" height="12" rx="2" fill="#f472b6"/><rect x="-8" y="-58" width="16" height="52" fill="url(#ld${k})"/><path d="M-8-6H8L0 14z" fill="#f3d9a4"/><path d="M-2.8 5H2.8L0 14z" fill="#333"/></g>`;
  } else {
    o += `<rect x="-76" y="-60" width="152" height="118" rx="12" fill="url(#lp${k})"/>${[0, 1, 2].map((j) => `<circle cx="-50" cy="${-30 + j * 34}" r="11" fill="${j < 2 ? '#16a34a' : 'none'}" stroke="${j < 2 ? '#16a34a' : '#94a3b8'}" stroke-width="3"/>${j < 2 ? `<path d="M-56 ${-30 + j * 34}l4 5 8-10" stroke="#fff" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>` : ''}<rect x="-30" y="${-35 + j * 34}" width="${86 - j * 12}" height="7" rx="3.5" fill="#94a3b8"/><rect x="-30" y="${-24 + j * 34}" width="${56 - j * 8}" height="5" rx="2.5" fill="#cbd5e1"/>`).join('')}`;
  }
  return (
    o +
    `</g><g fill="#fde68a"><path class="tw" transform="translate(40 40) scale(.9)" d="M0-10C1-3 3-1 10 0 3 1 1 3 0 10-1 3-3 1-10 0-3-1-1-3 0-10z"/><path class="tw" style="animation-delay:-1s" transform="translate(284 150) scale(.7)" d="M0-10C1-3 3-1 10 0 3 1 1 3 0 10-1 3-3 1-10 0-3-1-1-3 0-10z"/></g></svg>`
  );
}

export function buildFoundationSceneSvg(): string {
  return `<svg class="scn" viewBox="0 0 900 360" preserveAspectRatio="xMidYMid slice" xmlns="http://www.w3.org/2000/svg">
    <defs>
      <radialGradient id="fndGlow" cx="25%" cy="48%" r="48%">
        <stop offset="0%" stop-color="#fde68a" stop-opacity=".38"/>
        <stop offset="55%" stop-color="#1d4ed8" stop-opacity=".18"/>
        <stop offset="100%" stop-color="#050c24" stop-opacity="0"/>
      </radialGradient>
      <linearGradient id="fndGold" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#fef3c7"/>
        <stop offset="50%" stop-color="#f59e0b"/>
        <stop offset="100%" stop-color="#b45309"/>
      </linearGradient>
      <linearGradient id="fndPage" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stop-color="#fffdf5"/>
        <stop offset="100%" stop-color="#eadcb6"/>
      </linearGradient>
      <pattern id="fndGeo" width="56" height="56" patternUnits="userSpaceOnUse">
        <path d="M28 6L50 28 28 50 6 28z" fill="none" stroke="#fde68a" stroke-width=".9" opacity=".12"/>
        <circle cx="28" cy="28" r="5" fill="none" stroke="#fde68a" stroke-width=".8" opacity=".12"/>
      </pattern>
    </defs>
    <rect width="900" height="360" fill="url(#fndGeo)"/>
    <rect width="900" height="360" fill="url(#fndGlow)"/>

    <!-- نجوم متلألئة وهلال -->
    <g fill="#fde68a" opacity=".85">
      <circle cx="95" cy="54" r="2.2" class="tw"/>
      <circle cx="170" cy="36" r="1.6" class="tw"/>
      <circle cx="330" cy="48" r="2" class="tw"/>
      <circle cx="420" cy="72" r="1.5" class="tw"/>
      <path d="M126 68a26 26 0 1 0 32 32 21 21 0 1 1-32-32z" opacity=".9"/>
    </g>

    <!-- قوس إسلامي ذهبي مع كتاب مفتوح على الجانب الأيسر -->
    <g transform="translate(215 205)">
      <path d="M-128 155V-12Q-128-110 0-142Q128-110 128-12V155Z" fill="#071538" fill-opacity=".55" stroke="url(#fndGold)" stroke-width="2.5"/>
      <path d="M-108 155V-6Q-108-92 0-120Q108-92 108-6V155Z" fill="none" stroke="#fde68a" stroke-opacity=".28" stroke-width="1.2" stroke-dasharray="6 6"/>

      <!-- هالة الحرف -->
      <circle cx="0" cy="-34" r="46" fill="#fde68a" fill-opacity=".12" stroke="url(#fndGold)" stroke-width="1.8"/>
      <text y="-14" text-anchor="middle" font-family="Amiri,serif" font-weight="700" font-size="60" fill="url(#fndGold)">ض</text>

      <!-- كتاب التأسيس المفتوح -->
      <g transform="translate(0 70)">
        <path d="M0 36Q-52 22-94 30V-30Q-52-38 0-20Z" fill="url(#fndPage)" stroke="#d9a521" stroke-width="1.8"/>
        <path d="M0 36Q52 22 94 30V-30Q52-38 0-20Z" fill="url(#fndPage)" stroke="#d9a521" stroke-width="1.8"/>
        <path d="M0-20V36" stroke="#b45309" stroke-width="2.2"/>
        <path d="M-78 -14Q-44 -20 -14 -10M-78 -2Q-44 -8 -14 2M-78 10Q-44 4 -14 14" stroke="#94a3b8" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        <path d="M14 -10Q44 -20 78 -14M14 2Q44 -8 78 -2M14 14Q44 4 78 10" stroke="#94a3b8" stroke-width="2.2" fill="none" stroke-linecap="round"/>
        <path d="M18-24v32l6-4 6 4v-34z" fill="#dc2626"/>
      </g>
    </g>

    <!-- تلال وأمواج سفلية ناعمة -->
    <path d="M0 312Q220 268 460 306T900 284V360H0Z" fill="#0a1f5c" opacity=".68"/>
    <path d="M0 332Q260 298 540 328T900 314V360H0Z" fill="#050c24" opacity=".9"/>
  </svg>`;
}
