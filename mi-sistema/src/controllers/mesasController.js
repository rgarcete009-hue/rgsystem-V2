// src/controllers/mesasController.js
const { Mesa, Pedido } = require('../models');

const listarMesas = async (req, res) => {
  try {
    const mesas = await Mesa.findAll({
      include: [{
        model: Pedido,
        where: { estado: 'abierto', tipo: 'mesa' },
        required: false,
        attributes: ['id'],
      }],
      order: [['nombre', 'ASC']],
    });

    const data = mesas.map(m => ({
      id: m.id,
      nombre: m.nombre,
      estado: m.estado,
      pedido_abierto_id: (m.Pedidos && m.Pedidos[0]) ? m.Pedidos[0].id : null,
    }));

    res.json(data);
  } catch (e) {
    console.error('listarMesas error:', e);
    res.status(500).json({ message: e.message });
  }
};

module.exports = { listarMesas };
