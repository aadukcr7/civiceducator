const express = require('express');
const { isAuthenticated } = require('../middleware/auth');
const { chatbotPage, askChatbot } = require('../controllers/chatbotController');

const { chatbotLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

router.use(isAuthenticated);

router.get('/', chatbotPage);
router.post('/ask', chatbotLimiter, askChatbot);

module.exports = router;
