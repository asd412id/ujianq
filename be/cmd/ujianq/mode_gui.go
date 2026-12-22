//go:build windows && gui

package main

// guiMode = true untuk build UjianQ.exe (-ldflags "-H=windowsgui").
// Hasil dan error ditampilkan lewat MessageBox, bukan stdout.
const guiMode = true
