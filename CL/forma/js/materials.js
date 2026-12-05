// ספריית חומרים למצב Visualization (בסגנון Shapr3D)
// p = פרמטרים של MeshPhysicalMaterial; color = צבע ברירת מחדל; tint = האם המשתמש יכול לשנות צבע
export const MATS = [
  { id: 'glossy-abs', name: 'Glossy ABS', cat: 'Plastic', color: '#e52e2e', tint: true, p: { metalness: 0, roughness: 0.16, clearcoat: 0.6, clearcoatRoughness: 0.08, envMapIntensity: 0.9 } },
  { id: 'matte-abs', name: 'Matte ABS', cat: 'Plastic', color: '#3d6fd8', tint: true, p: { metalness: 0, roughness: 0.72, envMapIntensity: 0.6 } },
  { id: 'acrylic', name: 'Standard Acrylic', cat: 'Plastic', color: '#f2f2f2', tint: true, p: { metalness: 0, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1 } },
  { id: 'soft-touch', name: 'Soft Touch Plastic', cat: 'Plastic', color: '#3a3b3f', tint: true, p: { metalness: 0, roughness: 0.92, sheen: 0.4, sheenRoughness: 0.8, envMapIntensity: 0.45 } },
  { id: 'carbon', name: 'Glossy Carbon Fiber', cat: 'Plastic', color: '#1d1e21', tint: false, p: { metalness: 0.35, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1 } },
  { id: 'nylon', name: 'Nylon (3D Print)', cat: 'Plastic', color: '#ecebe6', tint: true, p: { metalness: 0, roughness: 0.85, envMapIntensity: 0.5 } },

  { id: 'alu-brushed', name: 'Brushed Aluminum', cat: 'Metal', color: '#c4c8ce', tint: false, p: { metalness: 1, roughness: 0.38, envMapIntensity: 1.1 } },
  { id: 'alu-polished', name: 'Polished Aluminum', cat: 'Metal', color: '#d9dce0', tint: false, p: { metalness: 1, roughness: 0.14, envMapIntensity: 1.2 } },
  { id: 'steel', name: 'Stainless Steel', cat: 'Metal', color: '#b3b6bb', tint: false, p: { metalness: 1, roughness: 0.25, envMapIntensity: 1.1 } },
  { id: 'chrome', name: 'Chrome', cat: 'Metal', color: '#f4f5f7', tint: false, p: { metalness: 1, roughness: 0.03, envMapIntensity: 1.3 } },
  { id: 'anodized', name: 'Anodized Aluminum', cat: 'Metal', color: '#2c2f36', tint: true, p: { metalness: 0.85, roughness: 0.42, envMapIntensity: 1 } },
  { id: 'black-steel', name: 'Black Powder Coat', cat: 'Metal', color: '#222326', tint: true, p: { metalness: 0.2, roughness: 0.6, clearcoat: 0.2, envMapIntensity: 0.7 } },
  { id: 'gold', name: 'Gold', cat: 'Metal', color: '#e6b24c', tint: false, p: { metalness: 1, roughness: 0.18, envMapIntensity: 1.2 } },
  { id: 'copper', name: 'Copper', cat: 'Metal', color: '#d6845a', tint: false, p: { metalness: 1, roughness: 0.24, envMapIntensity: 1.1 } },
  { id: 'brass', name: 'Brass', cat: 'Metal', color: '#c9a548', tint: false, p: { metalness: 1, roughness: 0.3, envMapIntensity: 1.1 } },
  { id: 'galv', name: 'Galvanized Steel', cat: 'Metal', color: '#a7acb1', tint: false, p: { metalness: 0.9, roughness: 0.55, envMapIntensity: 0.9 } },

  { id: 'glass', name: 'Clear Glass', cat: 'Glass', color: '#ffffff', tint: true, p: { metalness: 0, roughness: 0.02, transmission: 1, thickness: 6, ior: 1.5, envMapIntensity: 1.2 } },
  { id: 'frosted', name: 'Frosted Glass', cat: 'Glass', color: '#f4f8fa', tint: true, p: { metalness: 0, roughness: 0.45, transmission: 1, thickness: 6, ior: 1.5, envMapIntensity: 1 } },
  { id: 'tinted', name: 'Tinted Glass', cat: 'Glass', color: '#6f8f9e', tint: true, p: { metalness: 0, roughness: 0.03, transmission: 0.9, thickness: 8, ior: 1.5, envMapIntensity: 1.2 } },
  { id: 'polycarb', name: 'Clear Polycarbonate', cat: 'Glass', color: '#eef3ff', tint: true, p: { metalness: 0, roughness: 0.08, transmission: 0.95, thickness: 3, ior: 1.58, clearcoat: 0.5, envMapIntensity: 1 } },

  { id: 'rubber', name: 'Rubber', cat: 'Other', color: '#27282b', tint: true, p: { metalness: 0, roughness: 0.95, envMapIntensity: 0.35 } },
  { id: 'ceramic', name: 'Glossy Ceramic', cat: 'Other', color: '#f5f4f0', tint: true, p: { metalness: 0, roughness: 0.1, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 0.9 } },
  { id: 'wood', name: 'Oak Wood', cat: 'Other', color: '#b98552', tint: true, p: { metalness: 0, roughness: 0.62, clearcoat: 0.15, envMapIntensity: 0.55 } },
  { id: 'concrete', name: 'Concrete', cat: 'Other', color: '#9d9b96', tint: true, p: { metalness: 0, roughness: 0.95, envMapIntensity: 0.35 } },
  { id: 'paint', name: 'Car Paint', cat: 'Other', color: '#1f4fbf', tint: true, p: { metalness: 0.55, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.1 } },
];
export const MAT = Object.fromEntries(MATS.map((m) => [m.id, m]));
export const MAT_CATS = ['Plastic', 'Metal', 'Glass', 'Other'];

// סביבות תאורה: רקע (CSS), עוצמת השתקפויות וחשיפה
export const ENVS = [
  { id: 'studio', name: 'Studio', dome: ['#ffffff', '#cfd1d6', '#7d8086'], bg: 'radial-gradient(120% 90% at 50% 10%, #fafafa 0%, #ececed 55%, #d8d8db 100%)', env: 1, exp: 1, shot: ['#fafafa', '#ececed', '#d8d8db'] },
  { id: 'white', name: 'White Seamless', dome: ['#ffffff', '#eeeeef', '#b4b6ba'], bg: '#ffffff', env: 1.05, exp: 1.05, shot: ['#ffffff', '#ffffff', '#ffffff'] },
  { id: 'gray', name: 'Neutral Gray', dome: ['#d6d7da', '#9fa1a6', '#3c3d41'], bg: 'radial-gradient(120% 90% at 50% 20%, #9b9ca1 0%, #77787d 60%, #5c5d62 100%)', env: 1, exp: 1, shot: ['#9b9ca1', '#77787d', '#5c5d62'] },
  { id: 'dark', name: 'Dark Studio', dome: ['#4a4c53', '#1e1f23', '#08080a'], bg: 'radial-gradient(110% 90% at 50% 15%, #3b3d44 0%, #1d1e22 60%, #0e0e10 100%)', env: 1.15, exp: 1.05, shot: ['#3b3d44', '#1d1e22', '#0e0e10'] },
  { id: 'warm', name: 'Warm Sunset', dome: ['#fff1de', '#f3b98d', '#5b3a2c'], light: 0xffe6c8, bg: 'linear-gradient(180deg, #f9d9b5 0%, #f2b98f 45%, #d99273 100%)', env: 1, exp: 1.05, tint: 0xffe0c2, shot: ['#f9d9b5', '#f2b98f', '#d99273'], lin: true },
  { id: 'sky', name: 'Blue Sky', dome: ['#6fb1ee', '#e3f0fb', '#6d6a63'], light: 0xf4f8ff, bg: 'linear-gradient(180deg, #8fc3f2 0%, #cfe6fa 55%, #eef3f6 100%)', env: 1, exp: 1.05, tint: 0xdcebff, shot: ['#8fc3f2', '#cfe6fa', '#eef3f6'], lin: true },
];
export const ENV = Object.fromEntries(ENVS.map((e) => [e.id, e]));

// תצוגה מקדימה של כדור חומר ב-CSS
export function sphereCSS(m, color) {
  const c = color || m.color; const p = m ? m.p : { metalness: 0.15, roughness: 0.5 };
  const glass = (p.transmission || 0) > 0.5; const metal = p.metalness > 0.6; const gl = Math.max(0, 1 - p.roughness * 1.4);
  const hi = `radial-gradient(circle at 34% 28%, rgba(255,255,255,${(0.25 + gl * 0.75).toFixed(2)}) 0%, rgba(255,255,255,0) ${(14 + p.roughness * 40).toFixed(0)}%)`;
  if (glass) return `${hi}, radial-gradient(circle at 60% 70%, rgba(255,255,255,.55), rgba(255,255,255,0) 40%), radial-gradient(circle at 50% 50%, ${c}33 0%, ${c}88 70%, #55606a 100%)`;
  if (metal) return `${hi}, linear-gradient(160deg, ${c} 0%, #ffffff 30%, ${c} 48%, #3a3c40 70%, ${c} 100%)`;
  return `${hi}, radial-gradient(circle at 40% 35%, ${c} 0%, ${c} 45%, color-mix(in srgb, ${c} 55%, #000) 100%)`;
}
