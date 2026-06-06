import express from 'express';
import { register, login, getUsers, updateUserRole } from '../controllers/authController.js';
import { requireAdmin } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.post('/register', register);
router.post('/login', login);

// Rutas de administración
router.get('/users', requireAdmin, getUsers);
router.put('/users/:id/role', requireAdmin, updateUserRole);

export default router;
