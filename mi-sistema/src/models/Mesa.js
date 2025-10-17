'use strict';
const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Mesa = sequelize.define('Mesa', {
  id:        { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
  nombre:    { type: DataTypes.STRING(50), allowNull: false },
  sector:    { type: DataTypes.STRING(50) },
  estado:    { type: DataTypes.ENUM('libre','ocupada','reservada'), allowNull: false, defaultValue: 'libre' },
  mozo_id:   { type: DataTypes.UUID, allowNull: true }
}, {
  tableName: 'mesas',
  timestamps: true,
  underscored: true, // mapea createdAt->created_at si tu tabla está así
});

module.exports = Mesa;
