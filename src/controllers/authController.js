import { query } from '../db/index.js';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';

const JWT_SECRET = process.env.JWT_SECRET || 'super-secret-jwt-key-for-trafficmap-mvp';

// Esquemas de validación con Zod
const registerSchema = z.object({
    email: z.string({ required_error: 'El email es requerido.' })
            .email('Introduce un correo electrónico válido.')
            .max(255, 'El email no puede superar los 255 caracteres.'),
    password: z.string({ required_error: 'La contraseña es requerida.' })
               .min(6, 'La contraseña debe tener al menos 6 caracteres.')
               .max(100, 'La contraseña no puede superar los 100 caracteres.'),
    role: z.string().optional().default('free')
});

const loginSchema = z.object({
    email: z.string({ required_error: 'El email es requerido.' })
            .email('Introduce un correo electrónico válido.'),
    password: z.string({ required_error: 'La contraseña es requerida.' })
});

// Registro de Usuario
export const register = async (req, res) => {
    const validation = registerSchema.safeParse(req.body);
    if (!validation.success) {
        return res.status(400).json({
            error: 'Errores de validación',
            details: validation.error.issues.map(err => ({
                field: err.path.join('.'),
                message: err.message
            }))
        });
    }

    const { email, password, role } = validation.data;

    try {
        // Verificar si el usuario ya existe
        const userExistsResult = await query('SELECT id FROM users WHERE email = $1', [email]);
        if (userExistsResult.rows.length > 0) {
            return res.status(400).json({ error: 'El correo electrónico ya está registrado.' });
        }

        // Hashear contraseña
        const salt = await bcrypt.genSalt(10);
        const passwordHash = await bcrypt.hash(password, salt);

        // Validar rol permitido (solo free o admin en el MVP)
        const userRole = (role === 'admin' || role === 'pro') ? role : 'free';

        // Insertar en base de datos
        const sql = `
            INSERT INTO users (email, password_hash, role)
            VALUES ($1, $2, $3)
            RETURNING id, email, role, created_at;
        `;
        const result = await query(sql, [email, passwordHash, userRole]);
        const newUser = result.rows[0];

        // Firmar JWT
        const token = jwt.sign(
            { id: newUser.id, email: newUser.email, role: newUser.role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.status(201).json({
            message: 'Usuario registrado exitosamente',
            token,
            user: {
                id: newUser.id,
                email: newUser.email,
                role: newUser.role
            }
        });
    } catch (error) {
        console.error('Error registering user:', error);
        res.status(500).json({ error: 'Error interno al registrar usuario.' });
    }
};

// Inicio de Sesión
export const login = async (req, res) => {
    const validation = loginSchema.safeParse(req.body);
    if (!validation.success) {
        return res.status(400).json({
            error: 'Errores de validación',
            details: validation.error.issues.map(err => ({
                field: err.path.join('.'),
                message: err.message
            }))
        });
    }

    const { email, password } = validation.data;

    try {
        // Buscar usuario en base de datos
        const sql = 'SELECT id, email, password_hash, role FROM users WHERE email = $1';
        const result = await query(sql, [email]);
        if (result.rows.length === 0) {
            return res.status(401).json({ error: 'Credenciales inválidas.' });
        }

        const user = result.rows[0];

        // Verificar contraseña
        const isMatch = await bcrypt.compare(password, user.password_hash);
        if (!isMatch) {
            return res.status(401).json({ error: 'Credenciales inválidas.' });
        }

        // Firmar JWT
        const token = jwt.sign(
            { id: user.id, email: user.email, role: user.role },
            JWT_SECRET,
            { expiresIn: '7d' }
        );

        res.json({
            message: 'Sesión iniciada exitosamente',
            token,
            user: {
                id: user.id,
                email: user.email,
                role: user.role
            }
        });
    } catch (error) {
        console.error('Error logging in user:', error);
        res.status(500).json({ error: 'Error interno al iniciar sesión.' });
    }
};

// ==========================================
// MÉTODOS DE ADMINISTRADOR (Fase 3.6)
// ==========================================

// Obtener lista de usuarios y estadísticas globales
export const getUsers = async (req, res) => {
    try {
        const sql = `
            SELECT id, email, role, created_at 
            FROM users 
            ORDER BY created_at DESC;
        `;
        const result = await query(sql);

        // Estadísticas extra (Opcional pero útil para el dashboard)
        const statsSql = `
            SELECT 
                (SELECT COUNT(*) FROM users) as total_users,
                (SELECT COUNT(*) FROM traffic_events WHERE status != 'rejected') as total_events,
                (SELECT COUNT(*) FROM traffic_events WHERE status = 'pending') as pending_events
        `;
        const statsResult = await query(statsSql);

        res.json({
            users: result.rows,
            stats: statsResult.rows[0]
        });
    } catch (error) {
        console.error('Error fetching users:', error);
        res.status(500).json({ error: 'Error interno al obtener usuarios.' });
    }
};

// Cambiar el rol de un usuario
export const updateUserRole = async (req, res) => {
    const { id } = req.params;
    const { role } = req.body;

    if (!['free', 'pro', 'admin'].includes(role)) {
        return res.status(400).json({ error: 'Rol inválido. Debe ser free, pro o admin.' });
    }

    // Evitar que el admin se quite el rol a sí mismo por error
    if (req.user.id === parseInt(id)) {
        return res.status(400).json({ error: 'No puedes cambiar tu propio rol desde este panel para evitar bloqueos accidentales.' });
    }

    try {
        const sql = `
            UPDATE users
            SET role = $1
            WHERE id = $2
            RETURNING id, email, role;
        `;
        const result = await query(sql, [role, id]);

        if (result.rows.length === 0) {
            return res.status(404).json({ error: 'Usuario no encontrado.' });
        }

        res.json({
            message: 'Rol actualizado exitosamente',
            user: result.rows[0]
        });
    } catch (error) {
        console.error('Error updating user role:', error);
        res.status(500).json({ error: 'Error interno al actualizar el rol.' });
    }
};

