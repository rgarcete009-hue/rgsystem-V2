// src/controllers/terrazasController.js
const { Terraza, Pedido } = require('../models');

const listarTerrazas = async (req, res) => {
  try {
    const terrazas = await Terraza.findAll({
      include: [{
        model: Pedido,
        as: 'pedidos', // 👈 alias consistente con el modelo
        where: { estado: 'abierto', tipo: 'terraza' },
        required: false,
        attributes: ['id'],
      }],
      order: [['nombre', 'ASC']],
    });

    const data = terrazas.map(t => ({
      id: t.id,
      nombre: t.nombre,
      estado: t.estado,
      capacidad: t.capacidad,
      pedido_abierto_id: (t.pedidos && t.pedidos.length > 0) ? t.pedidos[0].id : null,
    }));

    res.json(data);
  } catch (e) {
    console.error('listarTerrazas error:', e);
    res.status(500).json({ message: e.message });
  }
};

module.exports = { listarTerrazas };