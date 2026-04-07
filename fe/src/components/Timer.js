import React from 'react'
import Countdown from 'react-countdown'

export default function Timer({ endMs, onComplete, now }) {
  return (
    <Countdown date={endMs} onComplete={onComplete} now={now} />
  )
}
