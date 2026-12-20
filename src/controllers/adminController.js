const { validationResult } = require('express-validator');
const adminLevelsService = require('../services/adminLevelsService');
const User = require('../models/User');
const Progress = require('../models/Progress');

function auditLog(req, action, targetId) {
  console.log(
    JSON.stringify({
      type: 'admin-audit',
      at: new Date().toISOString(),
      adminId: req.user ? req.user.id : null,
      action,
      targetId,
      ip: req.ip,
    })
  );
}

function validationErrors(req) {
  const errors = validationResult(req);
  return errors.isEmpty() ? null : errors.array();
}

async function dashboard(req, res) {
  try {
    const [levels, userCount, progressStats] = await Promise.all([
      adminLevelsService.getLevels(),
      User.countAll(),
      Progress.getGlobalStats(),
    ]);

    const levelStats = adminLevelsService.getLevelStats(levels);

    return res.render('admin/index', {
      stats: {
        users: userCount,
        completedCount: progressStats.completedCount,
        averageScore: progressStats.averageScore,
        ...levelStats,
      },
    });
  } catch (err) {
    console.error('Admin dashboard error:', err);
    return res.status(500).render('404', { error: 'Unable to load admin dashboard' });
  }
}

async function usersPage(req, res) {
  try {
    const users = await User.listAll();
    return res.render('admin/users', { users, flash: null });
  } catch (err) {
    console.error('Admin users error:', err);
    return res.status(500).render('404', { error: 'Unable to load users' });
  }
}

async function toggleUser(req, res) {
  try {
    const userId = Number(req.params.id);
    const target = Number.isInteger(userId) ? await User.findById(userId) : null;
    if (!target) {
      return res.status(404).render('404', { error: 'User not found' });
    }

    let flash;
    if (target.id === req.user.id) {
      flash = 'You cannot disable your own account.';
    } else if (target.is_admin) {
      flash = 'Administrator accounts cannot be disabled here.';
    } else {
      // Decide from the stored state, never from a value submitted by the browser
      const nextDisabled = !target.is_disabled;
      await User.setDisabled(target.id, nextDisabled);
      auditLog(req, nextDisabled ? 'user.disable' : 'user.enable', target.id);
      flash = `User ${nextDisabled ? 'disabled' : 'enabled'} successfully.`;
    }

    const users = await User.listAll();
    return res.render('admin/users', { users, flash });
  } catch (err) {
    console.error('Admin toggle user error:', err);
    return res.status(500).render('404', { error: 'Unable to update user status' });
  }
}

async function resetUserPassword(req, res) {
  try {
    const userId = Number(req.params.id);
    const target = Number.isInteger(userId) ? await User.findById(userId) : null;
    if (!target) {
      return res.status(404).render('404', { error: 'User not found' });
    }
    if (target.is_admin && target.id !== req.user.id) {
      const users = await User.listAll();
      return res.render('admin/users', {
        users,
        flash: 'Administrator passwords cannot be reset here.',
      });
    }

    const tempPassword = User.generateTempPassword();
    // updatePassword also stamps password_changed_at, which signs the user out everywhere
    await User.updatePassword(target.id, tempPassword);
    auditLog(req, 'user.reset-password', target.id);
    const users = await User.listAll();

    // Shown once on this response only; give it to the user over a private channel
    res.set('Cache-Control', 'no-store');
    return res.render('admin/users', {
      users,
      flash: `Temporary password for user ${target.id}: ${tempPassword} (shown once; existing sessions were signed out)`,
    });
  } catch (err) {
    console.error('Admin reset password error:', err);
    return res.status(500).render('404', { error: 'Unable to reset password' });
  }
}

async function levelsPage(req, res) {
  try {
    const levels = await adminLevelsService.getLevels();
    return res.render('admin/levels', { levels });
  } catch (err) {
    console.error('Admin levels error:', err);
    return res.status(500).render('404', { error: 'Unable to load levels' });
  }
}

function newLevelPage(req, res) {
  return res.render('admin/level-edit', { level: null, errors: [] });
}

async function createLevel(req, res) {
  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/level-edit', {
      level: {
        title: req.body.title,
        description: req.body.description,
        icon: req.body.icon,
      },
      errors,
    });
  }

  try {
    await adminLevelsService.createLevel(req.body);
    return res.redirect('/admin/levels');
  } catch (err) {
    console.error('Admin create level error:', err);
    return res.status(500).render('404', { error: 'Unable to create level' });
  }
}

async function editLevelPage(req, res) {
  try {
    const level = await adminLevelsService.getLevel(req.params.levelId);
    if (!level) {
      return res.status(404).render('404', { error: 'Level not found' });
    }
    return res.render('admin/level-edit', { level, errors: [] });
  } catch (err) {
    console.error('Admin edit level error:', err);
    return res.status(500).render('404', { error: 'Unable to load level' });
  }
}

async function updateLevel(req, res) {
  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/level-edit', {
      level: {
        id: req.params.levelId,
        title: req.body.title,
        description: req.body.description,
        icon: req.body.icon,
        lessons: [],
        quiz: [],
      },
      errors,
    });
  }

  try {
    const updated = await adminLevelsService.updateLevel(req.params.levelId, req.body);

    if (!updated) {
      return res.status(404).render('404', { error: 'Level not found' });
    }

    return res.redirect('/admin/levels');
  } catch (err) {
    console.error('Admin update level error:', err);
    return res.status(500).render('404', { error: 'Unable to update level' });
  }
}

async function deleteLevel(req, res) {
  try {
    const removed = await adminLevelsService.deleteLevel(req.params.levelId);
    if (!removed) {
      return res.status(404).render('404', { error: 'Level not found' });
    }
    return res.redirect('/admin/levels');
  } catch (err) {
    console.error('Admin delete level error:', err);
    return res.status(500).render('404', { error: 'Unable to delete level' });
  }
}

async function lessonsPage(req, res) {
  try {
    const level = await adminLevelsService.getLevel(req.params.levelId);
    if (!level) {
      return res.status(404).render('404', { error: 'Level not found' });
    }
    return res.render('admin/lessons', { level });
  } catch (err) {
    console.error('Admin lessons error:', err);
    return res.status(500).render('404', { error: 'Unable to load lessons' });
  }
}

async function newLessonPage(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }
  return res.render('admin/lesson-edit', { level, lesson: null, errors: [] });
}

async function createLesson(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }

  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/lesson-edit', {
      level,
      lesson: {
        title: req.body.title,
        content: req.body.content,
        keyPoints: req.body.keyPoints,
        articles: req.body.articles,
        helpline: req.body.helpline,
      },
      errors,
    });
  }

  try {
    await adminLevelsService.createLesson(req.params.levelId, req.body);
    return res.redirect(`/admin/levels/${req.params.levelId}/lessons`);
  } catch (err) {
    console.error('Admin create lesson error:', err);
    return res.status(500).render('404', { error: 'Unable to create lesson' });
  }
}

async function editLessonPage(req, res) {
  try {
    const level = await adminLevelsService.getLevel(req.params.levelId);
    if (!level) {
      return res.status(404).render('404', { error: 'Level not found' });
    }

    const lesson = (level.lessons || []).find(
      (item) => Number(item.id) === Number(req.params.lessonId)
    );

    if (!lesson) {
      return res.status(404).render('404', { error: 'Lesson not found' });
    }

    return res.render('admin/lesson-edit', { level, lesson, errors: [] });
  } catch (err) {
    console.error('Admin edit lesson error:', err);
    return res.status(500).render('404', { error: 'Unable to load lesson' });
  }
}

async function updateLesson(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }

  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/lesson-edit', {
      level,
      lesson: {
        id: req.params.lessonId,
        title: req.body.title,
        content: req.body.content,
        keyPoints: req.body.keyPoints,
        articles: req.body.articles,
        helpline: req.body.helpline,
      },
      errors,
    });
  }

  try {
    const updated = await adminLevelsService.updateLesson(
      req.params.levelId,
      req.params.lessonId,
      req.body
    );

    if (!updated) {
      return res.status(404).render('404', { error: 'Lesson not found' });
    }

    return res.redirect(`/admin/levels/${req.params.levelId}/lessons`);
  } catch (err) {
    console.error('Admin update lesson error:', err);
    return res.status(500).render('404', { error: 'Unable to update lesson' });
  }
}

async function deleteLesson(req, res) {
  try {
    const removed = await adminLevelsService.deleteLesson(req.params.levelId, req.params.lessonId);
    if (!removed) {
      return res.status(404).render('404', { error: 'Lesson not found' });
    }
    return res.redirect(`/admin/levels/${req.params.levelId}/lessons`);
  } catch (err) {
    console.error('Admin delete lesson error:', err);
    return res.status(500).render('404', { error: 'Unable to delete lesson' });
  }
}

async function quizPage(req, res) {
  try {
    const level = await adminLevelsService.getLevel(req.params.levelId);
    if (!level) {
      return res.status(404).render('404', { error: 'Level not found' });
    }
    return res.render('admin/quiz', { level });
  } catch (err) {
    console.error('Admin quiz error:', err);
    return res.status(500).render('404', { error: 'Unable to load quiz' });
  }
}

async function newQuizPage(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }
  return res.render('admin/quiz-edit', { level, question: null, errors: [] });
}

async function createQuizQuestion(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }

  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/quiz-edit', {
      level,
      question: {
        question: req.body.question,
        options: req.body.options,
        correct: req.body.correct,
      },
      errors,
    });
  }

  try {
    await adminLevelsService.createQuizQuestion(req.params.levelId, req.body);
    return res.redirect(`/admin/levels/${req.params.levelId}/quiz`);
  } catch (err) {
    console.error('Admin create quiz error:', err);
    return res.status(500).render('404', { error: 'Unable to create quiz question' });
  }
}

async function editQuizQuestionPage(req, res) {
  try {
    const level = await adminLevelsService.getLevel(req.params.levelId);
    if (!level) {
      return res.status(404).render('404', { error: 'Level not found' });
    }

    const question = (level.quiz || []).find(
      (item) => Number(item.id) === Number(req.params.questionId)
    );

    if (!question) {
      return res.status(404).render('404', { error: 'Question not found' });
    }

    return res.render('admin/quiz-edit', { level, question, errors: [] });
  } catch (err) {
    console.error('Admin edit quiz error:', err);
    return res.status(500).render('404', { error: 'Unable to load quiz question' });
  }
}

async function updateQuizQuestion(req, res) {
  const level = await adminLevelsService.getLevel(req.params.levelId);
  if (!level) {
    return res.status(404).render('404', { error: 'Level not found' });
  }

  const errors = validationErrors(req);
  if (errors) {
    return res.render('admin/quiz-edit', {
      level,
      question: {
        id: req.params.questionId,
        question: req.body.question,
        options: req.body.options,
        correct: req.body.correct,
      },
      errors,
    });
  }

  try {
    const updated = await adminLevelsService.updateQuizQuestion(
      req.params.levelId,
      req.params.questionId,
      req.body
    );

    if (!updated) {
      return res.status(404).render('404', { error: 'Question not found' });
    }

    return res.redirect(`/admin/levels/${req.params.levelId}/quiz`);
  } catch (err) {
    console.error('Admin update quiz error:', err);
    return res.status(500).render('404', { error: 'Unable to update quiz question' });
  }
}

async function deleteQuizQuestion(req, res) {
  try {
    const removed = await adminLevelsService.deleteQuizQuestion(
      req.params.levelId,
      req.params.questionId
    );
    if (!removed) {
      return res.status(404).render('404', { error: 'Question not found' });
    }
    return res.redirect(`/admin/levels/${req.params.levelId}/quiz`);
  } catch (err) {
    console.error('Admin delete quiz error:', err);
    return res.status(500).render('404', { error: 'Unable to delete quiz question' });
  }
}

module.exports = {
  dashboard,
  usersPage,
  toggleUser,
  resetUserPassword,
  levelsPage,
  newLevelPage,
  createLevel,
  editLevelPage,
  updateLevel,
  deleteLevel,
  lessonsPage,
  newLessonPage,
  createLesson,
  editLessonPage,
  updateLesson,
  deleteLesson,
  quizPage,
  newQuizPage,
  createQuizQuestion,
  editQuizQuestionPage,
  updateQuizQuestion,
  deleteQuizQuestion,
};
