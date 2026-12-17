import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as readline from 'readline';

/**
 * 키 입력 전송용 PowerShell 을 한 번만 띄워 두고 재사용한다.
 * (실행할 때마다 새로 띄워 Add-Type 컴파일을 하면 수 초가 걸린다)
 * 표준 입력으로는 숫자로만 된 실행 계획("K:vk:mod,mod;D:ms")만 전달한다.
 */
const HOST_SCRIPT = `
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class RmcWinInput {
  [DllImport("user32.dll")]
  public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
  [DllImport("user32.dll")]
  public static extern uint MapVirtualKey(uint uCode, uint uMapType);
  [DllImport("user32.dll")]
  public static extern short GetAsyncKeyState(int vKey);
  public static void SendKey(byte vk, bool keyUp) {
    uint flags = 0;
    if ((vk >= 0x21 && vk <= 0x28) || vk == 0x2C || vk == 0x2D || vk == 0x2E || vk == 0x5B || vk == 0x5C) flags |= 0x0001;
    if (keyUp) flags |= 0x0002;
    keybd_event(vk, (byte)(MapVirtualKey(vk, 0) & 0xFF), flags, UIntPtr.Zero);
  }
}
"@
while ($null -ne ($plan = [Console]::In.ReadLine())) {
  try {
    foreach ($held in 0x10, 0x11, 0x12, 0x5B, 0x5C) {
      if ([RmcWinInput]::GetAsyncKeyState($held) -band 0x8000) { [RmcWinInput]::SendKey([byte]$held, $true) }
    }
    foreach ($item in $plan.Split(';')) {
      if ([string]::IsNullOrWhiteSpace($item)) { continue }
      $parts = $item.Split(':')
      if ($parts[0] -eq 'D') {
        Start-Sleep -Milliseconds ([int]$parts[1])
      } elseif ($parts[0] -eq 'K') {
        $vk = [byte]([int]$parts[1])
        [byte[]]$mods = @()
        if ($parts.Length -ge 3 -and $parts[2]) { [byte[]]$mods = @($parts[2].Split(',') | ForEach-Object { [byte]([int]$_) }) }
        foreach ($m in $mods) { [RmcWinInput]::SendKey($m, $false) }
        [RmcWinInput]::SendKey($vk, $false)
        Start-Sleep -Milliseconds 15
        [RmcWinInput]::SendKey($vk, $true)
        [Array]::Reverse($mods)
        foreach ($m in $mods) { [RmcWinInput]::SendKey($m, $true) }
        Start-Sleep -Milliseconds 20
      }
    }
    [Console]::Out.WriteLine('OK')
  } catch {
    [Console]::Out.WriteLine('ERR ' + $_.Exception.Message.Replace([Environment]::NewLine, ' '))
  }
}
`;

const PLAN_RE = /^[KD:;,0-9]+$/;
type SendResult = { ok: boolean; errorMessage?: string };

export class KeySender {
  private child: ChildProcessWithoutNullStreams | null = null;
  private pending: ((r: SendResult) => void) | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** 첫 키 입력이 느리지 않도록 앱 시작 때 미리 띄운다 */
  warmUp(): void {
    if (process.platform === 'win32') this.ensureChild();
  }

  send(plan: string): Promise<SendResult> {
    if (!PLAN_RE.test(plan)) return Promise.resolve({ ok: false, errorMessage: '잘못된 키 실행 계획입니다.' });
    const run = this.queue.then(() => this.sendNow(plan));
    this.queue = run;
    return run;
  }

  dispose(): void {
    this.child?.kill();
    this.child = null;
  }

  private sendNow(plan: string): Promise<SendResult> {
    return new Promise((resolve) => {
      const child = this.ensureChild();
      const timer = setTimeout(() => {
        this.finish({ ok: false, errorMessage: '키 입력 전송이 30초 안에 끝나지 않았습니다.' });
        this.dispose();
      }, 30000);
      this.pending = (r) => {
        clearTimeout(timer);
        resolve(r);
      };
      child.stdin.write(`${plan}\n`);
    });
  }

  private finish(result: SendResult): void {
    const done = this.pending;
    this.pending = null;
    done?.(result);
  }

  private ensureChild(): ChildProcessWithoutNullStreams {
    if (this.child) return this.child;
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(HOST_SCRIPT, 'utf16le').toString('base64')],
      { windowsHide: true },
    );
    readline.createInterface({ input: child.stdout }).on('line', (line) => {
      if (line === 'OK') this.finish({ ok: true });
      else if (line.startsWith('ERR ')) this.finish({ ok: false, errorMessage: line.slice(4) });
    });
    child.stderr.resume();
    child.stdin.on('error', () => undefined);
    const gone = (message: string) => {
      if (this.child !== child) return;
      this.child = null;
      this.finish({ ok: false, errorMessage: message });
    };
    child.on('error', (err) => gone(err.message));
    child.on('exit', (code) => gone(`키 입력 프로세스가 종료되었습니다 (코드 ${code}).`));
    this.child = child;
    return child;
  }
}

export const keySender = new KeySender();
