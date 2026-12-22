//go:build windows

package main

import (
	"runtime"
	"sync"
	"syscall"
	"unicode/utf16"
	"unsafe"

	"golang.org/x/sys/windows"
)

var (
	user32 = windows.NewLazySystemDLL("user32.dll")

	procMessageBoxW             = user32.NewProc("MessageBoxW")
	procDialogBoxIndirectParamW = user32.NewProc("DialogBoxIndirectParamW")
	procEndDialog               = user32.NewProc("EndDialog")
	procGetDlgItemTextW         = user32.NewProc("GetDlgItemTextW")
	procSetDlgItemTextW         = user32.NewProc("SetDlgItemTextW")
	procGetModuleHandleW        = windows.NewLazySystemDLL("kernel32.dll").NewProc("GetModuleHandleW")
)

const (
	mbOK              = 0x00000000
	mbIconWarning     = 0x00000030
	mbIconError       = 0x00000010
	mbIconInformation = 0x00000040
	mbTopmost         = 0x00040000

	wmInitDialog = 0x0110
	wmCommand    = 0x0111
	wmClose      = 0x0010

	dlgEditID   = 100
	dlgStaticID = 101
	dlgOKID     = 1
	dlgCancelID = 2

	dlgClassButton = 0x0080
	dlgClassEdit   = 0x0081
	dlgClassStatic = 0x0082

	wsChild         = 0x40000000
	wsVisible       = 0x10000000
	wsBorder        = 0x00800000
	wsTabStop       = 0x00010000
	wsPopup         = 0x80000000
	wsCaption       = 0x00C00000
	wsSysMenu       = 0x00080000
	wsExClientEdge  = 0x00000200
	dsModalFrame    = 0x00000080
	dsSetFont       = 0x00000040
	dsCenter        = 0x00000800
	esAutoHScroll   = 0x00000080
	esNumber        = 0x00002000
	bsDefPushButton = 0x00000001

	dialogStyle = wsPopup | wsCaption | wsSysMenu | dsModalFrame | dsSetFont | dsCenter
)

var (
	dialogMu       sync.Mutex
	dialogInitial  string
	dialogResult   string
	dialogAccepted bool

	dialogProcCallback = syscall.NewCallback(dialogProc)
)

func messageBox(title, text string, flags uint32) int {
	t, _ := windows.UTF16PtrFromString(title)
	x, _ := windows.UTF16PtrFromString(text)
	r, _, _ := procMessageBoxW.Call(0, uintptr(unsafe.Pointer(x)), uintptr(unsafe.Pointer(t)), uintptr(flags))
	return int(r)
}

func showError(title string, err error) {
	if err == nil {
		return
	}
	messageBox(title, err.Error(), mbOK|mbIconError|mbTopmost)
}

func dialogProc(hwnd, msg, wparam, lparam uintptr) uintptr {
	switch uint32(msg) {
	case wmInitDialog:
		t, _ := windows.UTF16PtrFromString(dialogInitial)
		_, _, _ = procSetDlgItemTextW.Call(hwnd, dlgEditID, uintptr(unsafe.Pointer(t)))
		return 1
	case wmCommand:
		id := uint32(wparam) & 0xFFFF
		switch id {
		case dlgOKID:
			dialogResult = getDialogItemText(hwnd, dlgEditID)
			dialogAccepted = true
			_, _, _ = procEndDialog.Call(hwnd, dlgOKID)
			return 1
		case dlgCancelID:
			dialogAccepted = false
			_, _, _ = procEndDialog.Call(hwnd, dlgCancelID)
			return 1
		}
	case wmClose:
		dialogAccepted = false
		_, _, _ = procEndDialog.Call(hwnd, 0)
		return 1
	}
	// Pesan yang tidak ditangani dijawab 0: dialog manager akan memproses
	// pesan default. Jangan memanggil DefDlgProcW dari dalam dialog proc
	// karena akan memicu dispatch ulang pesan yang sama (stack overflow).
	return 0
}

func getDialogItemText(hwnd uintptr, id uintptr) string {
	buf := make([]uint16, 512)
	_, _, _ = procGetDlgItemTextW.Call(hwnd, id, uintptr(unsafe.Pointer(&buf[0])), uintptr(len(buf)))
	return windows.UTF16ToString(buf)
}

type dlgBuilder struct {
	buf []byte
}

func (b *dlgBuilder) align4() {
	for len(b.buf)%4 != 0 {
		b.buf = append(b.buf, 0)
	}
}

func (b *dlgBuilder) u16(v uint16) {
	b.buf = append(b.buf, byte(v), byte(v>>8))
}

func (b *dlgBuilder) i16(v int16) { b.u16(uint16(v)) }

func (b *dlgBuilder) u32(v uint32) {
	b.buf = append(b.buf, byte(v), byte(v>>8), byte(v>>16), byte(v>>24))
}

func (b *dlgBuilder) str(s string) {
	for _, u := range utf16.Encode([]rune(s)) {
		b.u16(u)
	}
	b.u16(0)
}

// item menambahkan DLGITEMTEMPLATE lengkap dengan class ordinal dan judul.
func (b *dlgBuilder) item(style, exStyle uint32, x, y, cx, cy int16, id, classOrdinal uint16, title string) {
	b.align4()
	b.u32(style)
	b.u32(exStyle)
	b.i16(x)
	b.i16(y)
	b.i16(cx)
	b.i16(cy)
	b.u16(id)
	b.u16(0xFFFF) // class atom
	b.u16(classOrdinal)
	b.str(title)
	b.u16(0) // ukuran data creation tambahan = 0
}

func buildPortDialogTemplate(title, prompt string) []byte {
	const itemCount = 4
	var b dlgBuilder
	// DLGTEMPLATE (18 byte) + menu/class/title + font (DS_SETFONT)
	b.u32(dialogStyle)
	b.u32(0)
	b.u16(itemCount)
	b.i16(0) // x
	b.i16(0) // y
	b.i16(280)
	b.i16(92)
	b.u16(0) // menu
	b.u16(0) // class default
	b.str(title)
	// DS_SETFONT: ukuran font (point) lalu nama font
	b.u16(9)
	b.str("Segoe UI")

	b.item(wsChild|wsVisible, 0, 10, 12, 260, 16, dlgStaticID, dlgClassStatic, prompt)
	b.item(wsChild|wsVisible|wsBorder|wsTabStop|esNumber|esAutoHScroll, wsExClientEdge, 10, 34, 260, 16, dlgEditID, dlgClassEdit, "")
	b.item(wsChild|wsVisible|wsTabStop|bsDefPushButton, 0, 150, 62, 55, 16, dlgOKID, dlgClassButton, "OK")
	b.item(wsChild|wsVisible|wsTabStop, 0, 212, 62, 58, 16, dlgCancelID, dlgClassButton, "Batal")
	return b.buf
}

// promptText menampilkan dialog input teks modal (Win32 DialogBoxIndirectParamW).
func promptText(title, prompt, initial string) (string, bool) {
	dialogMu.Lock()
	defer dialogMu.Unlock()

	runtime.LockOSThread()
	defer runtime.UnlockOSThread()

	dialogInitial = initial
	dialogResult = ""
	dialogAccepted = false

	tpl := buildPortDialogTemplate(title, prompt)
	inst, _, _ := procGetModuleHandleW.Call(0)
	r, _, _ := procDialogBoxIndirectParamW.Call(inst, uintptr(unsafe.Pointer(&tpl[0])), 0, dialogProcCallback, 0)
	runtime.KeepAlive(tpl)
	if int32(r) == -1 {
		return "", false
	}
	return dialogResult, dialogAccepted
}
