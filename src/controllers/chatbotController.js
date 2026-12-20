const { askLessonAssistant } = require('../services/chatbotService');

const MAX_QUESTION_LENGTH = 500;

function chatbotPage(req, res) {
  return res.render('chatbot');
}

async function askChatbot(req, res) {
  try {
    const question = String(req.body.question || '')
      .trim()
      .slice(0, MAX_QUESTION_LENGTH);

    if (!question) {
      return res.status(400).json({
        answer: 'Please type your question first.',
        confidence: 0,
        sources: [],
        citations: [],
        isFallback: true,
      });
    }

    const response = await askLessonAssistant(question);
    return res.json(response);
  } catch (err) {
    console.error('Chatbot request error:', err);
    return res.status(500).json({
      answer: 'Unable to answer right now. Please try again.',
      confidence: 0,
      sources: [],
      citations: [],
      isFallback: true,
    });
  }
}

module.exports = {
  chatbotPage,
  askChatbot,
};
