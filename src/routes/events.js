import express from 'express';
import { 
    getEvents, 
    createEvent, 
    extractAIEvent,
    getPendingEvents,
    getAllEvents,
    approveEvent,
    rejectEvent,
    extractAIEventFromImage
} from '../controllers/eventController.js';
import { optionalAuth, requireAdmin } from '../middlewares/authMiddleware.js';

const router = express.Router();

router.get('/', getEvents);
router.post('/', optionalAuth, createEvent);
router.post('/extract-ai', optionalAuth, extractAIEvent);
router.post('/extract-image', optionalAuth, extractAIEventFromImage);

// Rutas de moderación (Solo administradores)
router.get('/pending', requireAdmin, getPendingEvents);
router.get('/all', requireAdmin, getAllEvents);
router.post('/:id/approve', requireAdmin, approveEvent);
router.post('/:id/reject', requireAdmin, rejectEvent);

export default router;
