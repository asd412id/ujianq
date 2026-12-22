//go:build !windows

package main

import (
	"fmt"
	"os"
)

func main() {
	fmt.Fprintln(os.Stderr, "UjianQ manager hanya didukung di Windows.")
	os.Exit(1)
}
