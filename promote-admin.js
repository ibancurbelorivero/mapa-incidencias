import pool from './src/db/index.js';

async function promoteToAdmin() {
    const email = process.argv[2];

    if (!email) {
        console.error('❌ ERROR: Debes proporcionar un correo electrónico.');
        console.log('Uso: node promote-admin.js correo@ejemplo.com');
        process.exit(1);
    }

    try {
        console.log(`Buscando usuario con correo: ${email}...`);
        
        // Verificar si el usuario existe
        const userCheck = await pool.query('SELECT id, email, role FROM users WHERE email = $1', [email]);
        
        if (userCheck.rows.length === 0) {
            console.error(`❌ ERROR: No se encontró ningún usuario registrado con el correo: ${email}`);
            console.log('Asegúrate de que el usuario se haya registrado primero en la aplicación.');
            process.exit(1);
        }

        const user = userCheck.rows[0];
        if (user.role === 'admin') {
            console.log(`ℹ️ INFO: El usuario ${email} ya es Administrador.`);
            process.exit(0);
        }

        // Actualizar rol a admin
        await pool.query("UPDATE users SET role = 'admin', updated_at = CURRENT_TIMESTAMP WHERE email = $1", [email]);
        
        console.log(`✅ EXITO: El usuario ${email} ha sido promovido a ADMINISTRADOR con éxito.`);
        process.exit(0);
    } catch (err) {
        console.error('❌ ERROR al conectar o consultar la base de datos:');
        console.error(err.message);
        process.exit(1);
    }
}

promoteToAdmin();
