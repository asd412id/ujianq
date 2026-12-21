// Third-party libraries whose shipped types do not match this codebase's
// loosely-typed legacy usage. Declaring them as `any` keeps the migration
// incremental without blocking the build; tighten per module when touched.
declare module 'flowbite-react';
declare module 'react-icons/*';
declare module 'html2pdf.js';
declare module 'dateformat';
declare module 'md5';
declare module 'is-base64';
declare module 'limit-text-js';
declare module 'striptags';
declare module 'dompurify';
declare module 'react-countdown';
declare module 'react-infinite-scroll-component';
declare module 'react-xarrows';
declare module 'react-leader-line';
declare module 'print-html-element';
declare module 'exceljs';
declare module 'file';
declare module 'ckeditor5-custom-build';
declare module '*.png' {
  const src: string;
  export default src;
}
declare module '*.svg' {
  const src: string;
  export default src;
}
declare module '*.css';

// Legacy vendor-prefixed AudioContext still used for exam notification sounds.
interface Window {
  webkitAudioContext?: any;
}
