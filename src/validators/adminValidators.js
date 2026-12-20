const { body } = require('express-validator');

const levelValidation = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Title is required')
    .isLength({ max: 150 })
    .withMessage('Title is too long'),
  body('description')
    .trim()
    .notEmpty()
    .withMessage('Description is required')
    .isLength({ max: 1000 })
    .withMessage('Description is too long'),
  body('icon')
    .trim()
    .notEmpty()
    .withMessage('Icon is required')
    .isLength({ max: 50 })
    .withMessage('Icon is too long'),
];

const lessonValidation = [
  body('title')
    .trim()
    .notEmpty()
    .withMessage('Title is required')
    .isLength({ max: 150 })
    .withMessage('Title is too long'),
  body('content')
    .trim()
    .notEmpty()
    .withMessage('Content is required')
    .isLength({ max: 20000 })
    .withMessage('Content is too long'),
];

const quizValidation = [
  body('question')
    .trim()
    .notEmpty()
    .withMessage('Question is required')
    .isLength({ max: 500 })
    .withMessage('Question is too long'),
  body('options')
    .trim()
    .notEmpty()
    .withMessage('Options are required')
    .isLength({ max: 2000 })
    .withMessage('Options are too long'),
  body('correct')
    .trim()
    .notEmpty()
    .withMessage('Correct index is required')
    .isInt({ min: 0, max: 20 })
    .withMessage('Correct index must be a whole number'),
];

module.exports = {
  levelValidation,
  lessonValidation,
  quizValidation,
};
