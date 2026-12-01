/**
 * Romantic Gift Catalog & Celebration Particle Effects
 */

export const GIFTS = [
  {
    id: 'rose',
    name: 'Rose Bouquet',
    thaiName: 'ช่อดอกกุหลาบ',
    tagline: 'ช่อดอกไม้แทนความรู้สึกดีๆ',
    defaultMsg: 'ดอกกุหลาบช่อนี้ให้เธอคนพิเศษนะ 🌹',
    image: '/assets/gift-rose.png',
    particles: ['🌹', '🌸', '🩷', '✨'],
    bgGlow: 'radial-gradient(circle, rgba(255,214,224,0.65) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'teddy',
    name: 'Cuddle Teddy',
    thaiName: 'ตุ๊กตาหมีกอดอุ่น',
    tagline: 'เอาไว้กอดเวลาคิดถึงกัน',
    defaultMsg: 'ฝากน้องหมีไปกอดเธอแทนเรานะ 🧸💗',
    image: '/assets/gift-teddy.png',
    particles: ['🧸', '🤍', '🩷', '✨'],
    bgGlow: 'radial-gradient(circle, rgba(248,225,204,0.65) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'heart',
    name: 'My Whole Heart',
    thaiName: 'หัวใจดวงน้อย',
    tagline: 'ยกให้หมดเลยทั้งดวง',
    defaultMsg: 'ยกหัวใจดวงนี้ให้เธอเก็บไว้ดูแลนะ 💗',
    image: '/assets/gift-heart.png',
    particles: ['💗', '💕', '💖', '✨'],
    bgGlow: 'radial-gradient(circle, rgba(255,204,220,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'ring',
    name: 'Promise Ring',
    thaiName: 'แหวนแทนใจ',
    tagline: 'จองไว้เป็นคนพิเศษของฉัน',
    defaultMsg: 'อยากจองเธอไว้เป็นคนพิเศษของเราไปนานๆ เลย 💍✨',
    image: '/assets/gift-ring.png',
    particles: ['✨', '💎', '🩷', '🌟'],
    bgGlow: 'radial-gradient(circle, rgba(255,235,205,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'potion',
    name: 'Love Potion',
    thaiName: 'น้ำยาแห่งความรัก',
    tagline: 'สูตรพิเศษหวานซ่อนเปรี้ยว',
    defaultMsg: 'น้ำยาแห่งความรัก ขวดนี้มีผลข้างเคียงคือคิดถึงเราไม่หยุดนะ 🧪💕',
    image: '/assets/gift-potion.png',
    particles: ['🫧', '🩷', '✨', '🍓'],
    bgGlow: 'radial-gradient(circle, rgba(255,210,230,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'cake',
    name: 'Sweet Cake',
    thaiName: 'เค้กสตรอว์เบอร์รี',
    tagline: 'เติมความหวานให้วันของเธอ',
    defaultMsg: 'เค้กนี้หวานแค่ไหน ก็ยังไม่เท่าความน่ารักของเธอเลย 🍰🍓',
    image: '/assets/gift-cake.png',
    particles: ['🍓', '🍰', '✨', '🩷'],
    bgGlow: 'radial-gradient(circle, rgba(255,228,225,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'starjar',
    name: 'Jar of Stars',
    thaiName: 'ขวดโหลเก็บดาว',
    tagline: 'รวบรวมคำอธิษฐานให้เธอ',
    defaultMsg: 'เก็บดาวทุกดวงมาขอพรให้เธอมีรอยยิ้มในทุกๆ วันนะ 🌟',
    image: '/assets/gift-starjar.png',
    particles: ['⭐', '✨', '🌟', '💛'],
    bgGlow: 'radial-gradient(circle, rgba(255,242,188,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
  {
    id: 'ticket',
    name: 'Love Date Ticket',
    thaiName: 'คูปองตามใจ 1 วัน',
    tagline: 'ตั๋วเดทพิเศษ + กอดฟรีไม่อั้น',
    defaultMsg: 'คูปองพิเศษ: ใช้แลกเดทสุดน่ารัก + ตามใจเธอทั้งวันได้เลย 🎟️💕',
    image: '/assets/gift-ticket.svg',
    particles: ['🎀', '💕', '✨', '🌸'],
    bgGlow: 'radial-gradient(circle, rgba(255,222,235,0.7) 0%, rgba(255,253,247,0) 72%)',
  },
];

export function getGiftById(id) {
  return GIFTS.find((g) => g.id === id) || GIFTS[0];
}

/**
 * Spawns adorable floating emoji/sparkle particles bursting from center or top
 */
export function spawnParticles(container, emojis = ['🩷', '✨', '🌸', '💕'], count = 26) {
  if (!container) return;
  for (let i = 0; i < count; i++) {
    const el = document.createElement('span');
    el.className = 'floating-particle';
    el.textContent = emojis[i % emojis.length];
    const angle = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.4;
    const distance = 90 + Math.random() * 170;
    const tx = Math.cos(angle) * distance;
    const ty = Math.sin(angle) * distance - 70;
    const rot = (Math.random() - 0.5) * 50;
    const size = 16 + Math.random() * 14;
    const delay = Math.random() * 220;

    el.style.setProperty('--tx', `${tx.toFixed(1)}px`);
    el.style.setProperty('--ty', `${ty.toFixed(1)}px`);
    el.style.setProperty('--rot', `${rot.toFixed(1)}deg`);
    el.style.fontSize = `${size.toFixed(0)}px`;
    el.style.animationDelay = `${delay.toFixed(0)}ms`;

    container.appendChild(el);
    setTimeout(() => el.remove(), 1900 + delay);
  }
}
