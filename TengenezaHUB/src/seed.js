// npm run seed  -> adds demo fundis, a demo customer, bookings and reviews
require('dotenv').config();
const bcrypt = require('bcryptjs');
const db = require('./db');
const hash = bcrypt.hashSync('password123', 10);

const fundis = [
  ['James Mwangi', '254711000001', 'Ruaka', 'Electrical', 1500, 8, 'Sockets, wiring and fault finding. Neat work, fair prices.', 1, 1],
  ['Peter Otieno', '254711000002', 'Utawala', 'Plumbing', 1200, 5, 'Leaks, taps, toilets and water tank fittings.', 1, 1],
  ['Brian Kiptoo', '254711000003', 'Kayole', 'CCTV', 4500, 6, 'CCTV and alarm installation for homes and shops.', 1, 0],
  ['Samuel Njoroge', '254711000004', 'Rongai', 'Electrical', 1000, 3, 'Lighting and house wiring.', 0, 0],
  ['Daniel Kamau', '254711000005', 'Ruaka', 'Plumbing', 1300, 10, 'Experienced plumber, available weekends.', 1, 1],
  ['Hassan Ali', '254711000006', 'Kasarani', 'Carpentry', 2000, 7, 'Doors, wardrobes and kitchen cabinets.', 1, 0]
];
const comments = ['Arrived on time and fixed it fast.', 'Very professional, will book again.', 'Good work, fair price.', 'Explained the problem clearly.'];

async function seed() {
  await db.init();
  if ((await db.prepare("SELECT COUNT(*)::int n FROM users WHERE role!='admin'").get()).n > 0) {
    console.log('Database already has users, skipping seed.');
    return;
  }

  await db.transaction(async () => {
    const addUser = async (...values) => (await db.prepare('INSERT INTO users(name,email,phone,password_hash,role,estate) VALUES (?,?,?,?,?,?)').run(...values)).lastInsertRowid;
    const customer = await addUser('Demo Customer', 'demo.customer@example.com', '254722000001', hash, 'customer', 'Ruaka');
    for (const [i, fundi] of fundis.entries()) {
      const [name, phone, estate, skill, price, yrs, bio, avail, verified] = fundi;
      const email = `demo.fundi${i + 1}@example.com`;
      const id = await addUser(name, email, phone, hash, 'fundi', estate);
      await db.prepare(`INSERT INTO fundi_profiles(user_id, skill, price, years_experience, bio, available, verified, verification_status, whatsapp)
        VALUES (?,?,?,?,?,?,?,?,?)`).run(id, skill, price, yrs, bio, avail, verified, verified ? 'Approved' : 'Not submitted', phone);
      for (let k = 0; k < 3; k++) {
        const b = await db.prepare("INSERT INTO bookings(customer_id, fundi_id, date, time, problem, status, price, completed_at) VALUES (?,?,?,?,?, 'Done', ?, CURRENT_TIMESTAMP)").run(customer, id, '2026-11-0' + (k + 1), '10:00', 'Sample completed job', price);
        await db.prepare('INSERT INTO reviews(booking_id, customer_id, fundi_id, rating, comment) VALUES (?,?,?,?,?)').run(b.lastInsertRowid, customer, id, 4 + ((i + k) % 2), comments[(i + k) % comments.length]);
      }
    }
  })();
  console.log('Seeded. Demo logins (password: password123): demo.customer@example.com / 0722000001, demo.fundi1@example.com / 0711000001');
}

seed()
  .catch((error) => {
    console.error('Database seeding failed:', error);
    process.exitCode = 1;
  })
  .finally(() => db.close());
