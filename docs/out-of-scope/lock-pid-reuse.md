# Guarding the map lock against PID reuse

The map lock decides whether its holder is still running by its process id alone. It doesn't record the holder's start time, so a stale lock whose PID now belongs to another live process counts as held.

## Why this is out of scope

The lock file records the holder's `pid`, `command` and `since`. When a command finds a lock, `processIsAlive` sends signal 0 to that PID. If the process is gone, the command takes over the stale lock. If the PID is alive, the command retries for 5 seconds and then fails with `LockHeld`.

The proposed fix was to record the holder's start time in `LockHolder` and compare it with the start time of the live process, so a reused PID reads as stale. Node has no portable way to read another process's start time. Each platform needs its own source:

- Linux: field 22 of `/proc/<pid>/stat`, in clock ticks since boot.
- macOS: `ps -o lstart= -p <pid>`, a child process per check.
- Windows: `Get-Process` or `wmic` through PowerShell, a slow child process per check.

That adds three code paths, two child processes, and parsing of their output, all on the path every write command takes. The lock is tested on all three platforms in CI, so each path needs its own tests.

What PID reuse costs today is small. It only happens after a command crashes while holding the lock and the OS hands its PID to a new process before the next command runs. The next command then fails after 5 seconds with:

```
<command> could not take the lock on <home>: process <pid> (<command>) has held it since <since>. Wait for it to finish and try again. If no such process is running, remove <lock file>.
```

The message names the PID and the command that took the lock, so the engineer can see that the process now holding that PID is something else, and remove the file. Nothing is written under a lock that two commands hold at once.

## What would reopen this

- A report of the lock error naming a reused PID in normal use, rather than after a crash.
- Node gaining a portable API for another process's start time.

A lock file without the new field would fail to decode, which `attempt` already treats as stale, so adding the field later doesn't need a migration.

## Prior requests

- #291: "Fix the casts and swallowed errors the comment pass couldn't fix in place"
