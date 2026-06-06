import pg from 'pg';
import dotenv from 'dotenv';

dotenv.config();

const { Pool } = pg;

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  // Descomentar lo siguiente si usas SSL (ej. Supabase o Neon)
  // ssl: {
  //   rejectUnauthorized: false
  // }
});

export const query = (text, params) => pool.query(text, params);

// Manejar errores de conexión en el pool para evitar que la aplicación se caiga
pool.on('error', (err, client) => {
  console.error('Unexpected error on idle client', err);
});

export default pool;
