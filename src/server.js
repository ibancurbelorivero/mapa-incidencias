import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import path from 'path';
import { fileURLToPath } from 'url';
import eventRoutes from './routes/events.js';
import authRoutes from './routes/auth.js';
import { optionalAuth } from './middlewares/authMiddleware.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// Cabeceras de seguridad HTTP con Helmet y política de seguridad de contenido (CSP) adaptada
app.use(helmet({
    contentSecurityPolicy: {
        directives: {
            defaultSrc: ["'self'"],
            scriptSrc: ["'self'", "'unsafe-inline'", "https://cdn.tailwindcss.com", "https://unpkg.com"],
            scriptSrcAttr: ["'unsafe-inline'"],
            styleSrc: ["'self'", "'unsafe-inline'", "https://unpkg.com", "https://fonts.googleapis.com"],
            imgSrc: ["'self'", "data:", "https://*.basemaps.cartocdn.com", "https://*.tile.openstreetmap.org", "https://unpkg.com"],
            connectSrc: ["'self'", `http://localhost:${PORT}`, "https://router.project-osrm.org", "https://unpkg.com"],
            fontSrc: ["'self'", "https://fonts.gstatic.com"],
            objectSrc: ["'none'"],
            upgradeInsecureRequests: [],
        },
    },
}));

// Rate Limiter extensible: por usuario si está autenticado, de lo contrario por IP
const apiLimiter = rateLimit({
    windowMs: 15 * 60 * 1000, // 15 minutos
    limit: (req) => {
        if (req.user && (req.user.role === 'pro' || req.user.role === 'admin')) {
            return 500; // Límite premium
        }
        return 100; // Límite base
    },
    keyGenerator: (req) => {
        return req.user ? req.user.id : req.ip;
    },
    validate: { default: false },
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: {
        status: 429,
        error: 'Too Many Requests',
        message: 'Has realizado demasiadas solicitudes. Por favor, inténtalo de nuevo en 15 minutos.'
    }
});

// Middlewares
app.use(cors());
app.use(express.json({ limit: '10mb' }));

// Middleware opcional para identificar usuario autenticado y aplicar límites de rol
app.use('/api/', optionalAuth);

// Limitar todas las peticiones a la API
app.use('/api/', apiLimiter);

// Registro de Rutas
app.use('/api/auth', authRoutes);
app.use('/api/events', eventRoutes);

// Servir de manera segura únicamente index.html en la raíz sin exponer .env ni otros archivos del root
app.get('/', (req, res) => {
    res.sendFile(path.join(__dirname, '../index.html'));
});

// Evitar error 404 por el favicon.ico
app.get('/favicon.ico', (req, res) => res.status(204).end());

// Endpoint básico de estado
app.get('/health', (req, res) => {
    res.json({ status: 'ok', message: 'TrafficMap Backend MVP Operativo' });
});

app.listen(PORT, () => {
    console.log(`🚀 Servidor de Backend ejecutándose en http://localhost:${PORT}`);
});

