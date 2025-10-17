'use strict';

const { Op } = require('sequelize');
const { sequelize } = require('../config/database');
const { Pedido, PedidoDetalle, Mesa, Terraza, Cliente } = require('../models');

/**
 * Abre un pedido. Si es mesa/terraza y ya hay uno abierto, reutiliza ese pedido.
 * Body esperado:
 *  {
 *    tipo: 'mesa' | 'terraza' | 'delivery' | 'mostrador',
 *    mesa_id?: UUID,
 *    terraza_id?: UUID,
 *    cliente_id?: UUID,
 *    delivery?: {
 *      telefono?: string,
 *      direccion?: string,
 *      referencia?: string,
 *      nombre?: string,
 *      costo_envio?: number
 *    }
 *  }
 */
const abrirPedido = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { tipo, mesa_id, terraza_id, cliente_id, delivery } = req.body;

    // Si es mesa, reusar pedido abierto (evita duplicados)
    if (tipo === 'mesa' && mesa_id) {
      const existente = await Pedido.findOne({
        where: { tipo: 'mesa', mesa_id, estado: 'abierto' },
        transaction: t
      });
      if (existente) {
        await t.commit();
        return res.json({ id: existente.id, reused: true });
      }
    }

    // Si es terraza, reusar pedido abierto (evita duplicados)
    if (tipo === 'terraza' && terraza_id) {
      const existente = await Pedido.findOne({
        where: { tipo: 'terraza', terraza_id, estado: 'abierto' },
        transaction: t
      });
      if (existente) {
        await t.commit();
        return res.json({ id: existente.id, reused: true });
      }
    }

    const p = await Pedido.create({
      tipo,
      mesa_id: tipo === 'mesa' ? mesa_id : null,
      terraza_id: tipo === 'terraza' ? terraza_id : null,
      cliente_id: cliente_id || null,

      // Campos delivery
      delivery_telefono: delivery?.telefono || null,
      delivery_direccion: delivery?.direccion || null,
      delivery_referencia: delivery?.referencia || null,
      delivery_nombre: delivery?.nombre || null,
      costo_envio: delivery?.costo_envio || 0,

      estado: 'abierto',
    }, { transaction: t });

    // Marcar mesa como ocupada
    if (tipo === 'mesa' && mesa_id) {
      await Mesa.update(
        { estado: 'ocupada' },
        { where: { id: mesa_id }, transaction: t }
      );
    }

    // Marcar terraza como ocupada
    if (tipo === 'terraza' && terraza_id) {
      await Terraza.update(
        { estado: 'ocupada' },
        { where: { id: terraza_id }, transaction: t }
      );
    }

    await t.commit();
    return res.json({ id: p.id });
  } catch (e) {
    await t.rollback();
    console.error('abrirPedido error:', e);
    return res.status(400).json({ message: e.message });
  }
};


/**
 * Agrega detalles (ítems) al pedido.
 * Body esperado:
 *  { items: [{ producto_id, nombre, cantidad, precio_unitario, subtotal?, notas? }] }
 * - producto_id: INTEGER (alineado con tu esquema actual)
 */
const agregarDetalles = async (req, res) => {
  try {
    const { id } = req.params;  // pedido_id
    const { items } = req.body;

    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ message: 'Sin items' });
    }

    const rows = items.map((i) => {
      const cantidad = Number(i.cantidad || 0);
      const precio_unitario = Number(i.precio_unitario || 0);
      return {
        pedido_id: id,
        producto_id: Number(i.producto_id),
        nombre: String(i.nombre || '').slice(0, 255),
        cantidad: cantidad > 0 ? cantidad : 0,
        precio_unitario: precio_unitario >= 0 ? precio_unitario : 0,
        subtotal: i.subtotal != null ? Number(i.subtotal) : (precio_unitario * cantidad),
        notas: i.notas ? String(i.notas) : null,
        parent_id: i.parent_id || null
      };
    });

    // Validación rápida
    for (const r of rows) {
      if (!r.producto_id || r.cantidad <= 0 || r.precio_unitario < 0) {
        return res.status(400).json({ message: 'Ítem inválido (producto_id, cantidad > 0 y precio_unitario >= 0 son obligatorios).' });
      }
    }

    const created = await PedidoDetalle.bulkCreate(rows, { validate: true });
    return res.json(created);
  } catch (e) {
    console.error('agregarDetalles error:', e);
    return res.status(400).json({ message: e.message });
  }
};


/**
 * Obtiene los detalles (ítems) de un pedido.
 * GET /pedidos/:id/detalles
 */
const obtenerDetalles = async (req, res) => {
  try {
    const detalles = await PedidoDetalle.findAll({
      where: { pedido_id: req.params.id },
      order: [['created_at', 'ASC']]
    });
    return res.json(detalles);
  } catch (e) {
    console.error('obtenerDetalles error:', e);
    return res.status(500).json({ message: e.message });
  }
};


/**
 * Lista pedidos filtrando por tipo y estado (para "Delivery activos", etc.)
 * GET /pedidos?tipo=delivery&estado=abierto&q=juan&limit=50
 *
 * Requiere (opcional) tener la asociación:
 *   Pedido.belongsTo(Cliente, { foreignKey: 'cliente_id', as: 'cliente' })
 */
const listarPedidos = async (req, res) => {
  try {
    const { tipo, estado, q, limit = 50 } = req.query;

    const where = {};
    if (tipo) where.tipo = tipo;                 // 'delivery' | 'mesa' | 'terraza' | 'mostrador'
    if (estado) where.estado = estado;           // 'abierto' | 'en_preparacion' | 'listo' | 'entregado' | 'cobrado' | 'cancelado'

    // Búsqueda rápida por texto en campos delivery
    if (q && String(q).trim().length > 0) {
      const term = `%${String(q).trim()}%`;
      where[Op.or] = [
        { delivery_nombre:       { [Op.iLike]: term } },
        { delivery_telefono:     { [Op.iLike]: term } },
        { delivery_direccion:    { [Op.iLike]: term } },
        { delivery_referencia:   { [Op.iLike]: term } },
      ];
    }

    const pedidos = await Pedido.findAll({
      where,
      order: [['created_at', 'DESC']],
      limit: Math.min(Number(limit) || 50, 200),
      attributes: [
        'id',
        'tipo',
        'estado',
        'created_at',
        'costo_envio',
        'delivery_telefono',
        'delivery_direccion',
        'delivery_referencia',
        'delivery_nombre',
        'cliente_id',
        'mesa_id',
        'terraza_id'
      ],
      include: [
        { model: Cliente, as: 'cliente', attributes: ['id', 'nombre', 'ruc'], required: false }
      ]
    });

    return res.json(pedidos);
  } catch (e) {
    console.error('listarPedidos error:', e);
    return res.status(500).json({ message: e.message });
  }
};


/**
 * Obtiene un pedido por ID con todos sus detalles
 * GET /pedidos/:id
 */
const obtenerPedidoPorId = async (req, res) => {
  try {
    const { id } = req.params;

    const pedido = await Pedido.findByPk(id, {
      include: [
        { model: PedidoDetalle, as: 'detalles' },
        { model: Cliente, as: 'cliente', attributes: ['id', 'nombre', 'ruc'] },
        { model: Mesa, as: 'mesa', attributes: ['id', 'nombre'] },
        { model: Terraza, as: 'terraza', attributes: ['id', 'nombre'] }
      ]
    });

    if (!pedido) {
      return res.status(404).json({ message: 'Pedido no encontrado' });
    }

    return res.json(pedido);
  } catch (e) {
    console.error('obtenerPedidoPorId error:', e);
    return res.status(500).json({ message: e.message });
  }
};


/**
 * Actualiza el estado del pedido.
 * PATCH /pedidos/:id/estado  body: { estado: 'listo' | 'entregado' | ... }
 * Si es una mesa/terraza y se marca 'cobrado' o 'cancelado', libera la mesa/terraza.
 */
const actualizarEstadoPedido = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { id } = req.params;
    const { estado } = req.body;

    const p = await Pedido.findByPk(id, { transaction: t });
    if (!p) {
      await t.rollback();
      return res.status(404).json({ message: 'Pedido no encontrado' });
    }

    await p.update({ estado, updated_at: new Date() }, { transaction: t });

    // Si es mesa y el estado finaliza el pedido, liberar mesa
    if (p.tipo === 'mesa' && p.mesa_id && (estado === 'cobrado' || estado === 'cancelado')) {
      await Mesa.update({ estado: 'libre' }, { where: { id: p.mesa_id }, transaction: t });
    }

    // Si es terraza y el estado finaliza el pedido, liberar terraza
    if (p.tipo === 'terraza' && p.terraza_id && (estado === 'cobrado' || estado === 'cancelado')) {
      await Terraza.update({ estado: 'libre' }, { where: { id: p.terraza_id }, transaction: t });
    }

    await t.commit();
    return res.json({ ok: true });
  } catch (e) {
    await t.rollback();
    console.error('actualizarEstadoPedido error:', e);
    return res.status(400).json({ message: e.message });
  }
};


/**
 * Obtiene estadísticas de pedidos
 * GET /pedidos/stats?desde=2024-01-01&hasta=2024-01-31&tipo=mesa
 */
const obtenerEstadisticasPedidos = async (req, res) => {
  try {
    const { desde, hasta, tipo } = req.query;

    const where = {};
    if (desde || hasta) {
      if (desde && hasta) {
        where.created_at = { [Op.between]: [`${desde} 00:00:00`, `${hasta} 23:59:59`] };
      } else if (desde) {
        where.created_at = { [Op.gte]: `${desde} 00:00:00` };
      } else if (hasta) {
        where.created_at = { [Op.lte]: `${hasta} 23:59:59` };
      }
    }
    if (tipo) where.tipo = tipo;

    // Total de pedidos por estado
    const porEstado = await Pedido.findAll({
      where,
      attributes: ['estado', [sequelize.fn('COUNT', sequelize.col('id')), 'cantidad']],
      group: ['estado'],
      raw: true
    });

    // Total de pedidos por tipo
    const porTipo = await Pedido.findAll({
      where,
      attributes: ['tipo', [sequelize.fn('COUNT', sequelize.col('id')), 'cantidad']],
      group: ['tipo'],
      raw: true
    });

    // Total general
    const total = await Pedido.count({ where });

    return res.json({
      total,
      por_estado: porEstado,
      por_tipo: porTipo
    });
  } catch (e) {
    console.error('obtenerEstadisticasPedidos error:', e);
    return res.status(500).json({ message: e.message });
  }
};


/**
 * Actualiza un detalle del pedido
 * PATCH /pedidos/:pedidoId/detalles/:detalleId
 * Body: { cantidad?, precio_unitario?, notas? }
 */
const actualizarDetalle = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { pedidoId, detalleId } = req.params;
    const { cantidad, precio_unitario, notas } = req.body;

    const detalle = await PedidoDetalle.findByPk(detalleId, { transaction: t });
    if (!detalle) {
      await t.rollback();
      return res.status(404).json({ message: 'Detalle no encontrado' });
    }

    if (detalle.pedido_id !== pedidoId) {
      await t.rollback();
      return res.status(400).json({ message: 'El detalle no pertenece a este pedido' });
    }

    const updates = {};
    if (cantidad !== undefined) updates.cantidad = Number(cantidad);
    if (precio_unitario !== undefined) updates.precio_unitario = Number(precio_unitario);
    if (notas !== undefined) updates.notas = notas;

    // Recalcular subtotal si cambian cantidad o precio
    if (cantidad !== undefined || precio_unitario !== undefined) {
      const cant = cantidad !== undefined ? Number(cantidad) : detalle.cantidad;
      const precio = precio_unitario !== undefined ? Number(precio_unitario) : detalle.precio_unitario;
      updates.subtotal = cant * precio;
    }

    await detalle.update(updates, { transaction: t });
    await t.commit();

    return res.json(detalle);
  } catch (e) {
    await t.rollback();
    console.error('actualizarDetalle error:', e);
    return res.status(400).json({ message: e.message });
  }
};


/**
 * Elimina un detalle del pedido
 * DELETE /pedidos/:pedidoId/detalles/:detalleId
 */
const eliminarDetalle = async (req, res) => {
  const t = await sequelize.transaction();
  try {
    const { pedidoId, detalleId } = req.params;

    const detalle = await PedidoDetalle.findByPk(detalleId, { transaction: t });
    if (!detalle) {
      await t.rollback();
      return res.status(404).json({ message: 'Detalle no encontrado' });
    }

    if (detalle.pedido_id !== pedidoId) {
      await t.rollback();
      return res.status(400).json({ message: 'El detalle no pertenece a este pedido' });
    }

    await detalle.destroy({ transaction: t });
    await t.commit();

    return res.json({ ok: true, message: 'Detalle eliminado' });
  } catch (e) {
    await t.rollback();
    console.error('eliminarDetalle error:', e);
    return res.status(400).json({ message: e.message });
  }
};


/**
 * Calcula el total de un pedido (sumando todos los detalles)
 * GET /pedidos/:id/total
 */
const calcularTotalPedido = async (req, res) => {
  try {
    const { id } = req.params;

    const pedido = await Pedido.findByPk(id);
    if (!pedido) {
      return res.status(404).json({ message: 'Pedido no encontrado' });
    }

    const detalles = await PedidoDetalle.findAll({
      where: { pedido_id: id },
      attributes: [
        [sequelize.fn('SUM', sequelize.col('subtotal')), 'total_items'],
        [sequelize.fn('COUNT', sequelize.col('id')), 'cantidad_items']
      ],
      raw: true
    });

    const totalItems = Number(detalles[0]?.total_items || 0);
    const cantidadItems = Number(detalles[0]?.cantidad_items || 0);
    const costoEnvio = Number(pedido.costo_envio || 0);
    const totalFinal = totalItems + costoEnvio;

    return res.json({
      total_items: totalItems,
      cantidad_items: cantidadItems,
      costo_envio: costoEnvio,
      total_final: totalFinal
    });
  } catch (e) {
    console.error('calcularTotalPedido error:', e);
    return res.status(500).json({ message: e.message });
  }
};


module.exports = {
  abrirPedido,
  agregarDetalles,
  obtenerDetalles,
  obtenerPedidoPorId,
  listarPedidos,
  actualizarEstadoPedido,
  obtenerEstadisticasPedidos,
  actualizarDetalle,
  eliminarDetalle,
  calcularTotalPedido
};