'use strict'

const addon = require('./build/Release/traffic_lights.node')

const place = (handle) => {
  addon.place(handle)
}

const captionSide = (handle) => {
  const side = addon.captionSide(handle)
  return side === 'right' ? 'right' : 'left'
}

module.exports = { place, captionSide }
