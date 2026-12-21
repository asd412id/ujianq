import React from 'react'
import DTPicker from 'react-datepicker';
import "react-datepicker/dist/react-datepicker.css";

export default function DateTimePicker({ id, value, onChange, placeholder, dateFormat, showTime = false, timeFormat, disabled = false }: any) {
  return (
    <DTPicker
      id={id}
      selected={value}
      onChange={onChange}
      placeholderText={placeholder}
      dateFormat={dateFormat ?? 'dd-MMM-yyyy HH:mm'}
      showTimeSelect={showTime}
      timeIntervals={5}
      timeFormat={timeFormat ?? 'HH:mm'}
      className='block h-10 w-full rounded-lg border border-input bg-card px-3 py-2 text-sm text-foreground shadow-soft transition-colors placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60'
      calendarClassName='ujianq-datepicker'
      popperClassName='z-[60]'
      disabled={disabled}
    />
  )
}
