const express = require('express');
const router = express.Router();
const { listarTerrazas } = require('../controllers/terrazasController');

// GET /api/terrazas
router.get('/', listarTerrazas);

module.exports = router;
