'use strict';
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Terraza = sequelize.define('Terraza', {
  id: {
    type: DataTypes.UUID,
    defaultValue: DataTypes.UUIDV4,
    primaryKey: true
  },
  nombre: {
    type: DataTypes.STRING(100),
    allowNull: false,
    unique: true
  },
  estado: {
    type: DataTypes.ENUM('libre', 'ocupada'),
    defaultValue: 'libre'
  },
  capacidad: {
    type: DataTypes.INTEGER,
    allowNull: true
  },
  created_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  },
  updated_at: {
    type: DataTypes.DATE,
    defaultValue: DataTypes.NOW
  }
}, {
  tableName: 'terrazas',
  timestamps: false
});

// 👇 Asociación con Pedido
Terraza.associate = (models) => {
  Terraza.hasMany(models.Pedido, {
    foreignKey: 'terraza_id',
    as: 'pedidos'   // alias explícito
  });
};

module.exports = Terraza;