import { CommonModule } from '@angular/common';
import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Component, OnInit, computed, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { firstValueFrom } from 'rxjs';

interface SpinEntry {
  userId: string;
  result: string;
  timestamp: string;
}

interface ConfigResponse {
  wheelItems: string[];
  maxSpinsPerDay: number;
}

interface AuthResponse {
  token: string;
  userId: string;
}

@Component({
  selector: 'app-root',
  imports: [CommonModule, FormsModule],
  templateUrl: './app.html',
  styleUrl: './app.css'
})
export class App implements OnInit {
  readonly userId = signal('');
  readonly wheelItems = signal<string[]>([]);
  readonly maxSpinsPerDay = signal(3);
  readonly spinHistory = signal<SpinEntry[]>([]);
  readonly remainingSpins = signal(3);
  readonly rotation = signal(0);
  readonly isSpinning = signal(false);
  readonly result = signal('');
  readonly error = signal('');
  readonly showPopup = signal(false);
  readonly isAuthenticated = signal(false);

  readonly canSpin = computed(() => this.isAuthenticated() && !this.isSpinning() && this.remainingSpins() > 0);

  private token = '';

  constructor(private readonly http: HttpClient) {}

  async ngOnInit(): Promise<void> {
    await this.loadConfig();
  }

  segmentPath(index: number): string {
    const items = this.wheelItems();
    if (!items.length) return '';
    const cx = 150;
    const cy = 150;
    const radius = 140;
    const angle = (2 * Math.PI) / items.length;
    const start = -Math.PI / 2 + index * angle;
    const end = start + angle;
    const x1 = cx + radius * Math.cos(start);
    const y1 = cy + radius * Math.sin(start);
    const x2 = cx + radius * Math.cos(end);
    const y2 = cy + radius * Math.sin(end);
    const largeArc = angle > Math.PI ? 1 : 0;
    return `M ${cx} ${cy} L ${x1} ${y1} A ${radius} ${radius} 0 ${largeArc} 1 ${x2} ${y2} Z`;
  }

  labelPosition(index: number): { x: number; y: number; rotate: number } {
    const items = this.wheelItems();
    const angle = (360 / items.length) * index + 360 / items.length / 2 - 90;
    const rad = (angle * Math.PI) / 180;
    const distance = 85;
    return {
      x: 150 + distance * Math.cos(rad),
      y: 150 + distance * Math.sin(rad),
      rotate: angle + 90
    };
  }

  async login(): Promise<void> {
    this.error.set('');
    const trimmed = this.userId().trim();
    if (!trimmed) {
      this.error.set('Please enter a user ID.');
      return;
    }

    try {
      const auth = await firstValueFrom(
        this.http.post<AuthResponse>('/api/auth/session', { userId: trimmed })
      );
      this.token = auth.token;
      this.isAuthenticated.set(true);
      await this.loadHistory();
    } catch (_err) {
      this.error.set('Unable to start session.');
    }
  }

  restartGame(): void {
    if (this.isSpinning()) return;
    this.token = '';
    this.isAuthenticated.set(false);
    this.spinHistory.set([]);
    this.remainingSpins.set(this.maxSpinsPerDay());
    this.rotation.set(0);
    this.result.set('');
    this.error.set('');
    this.showPopup.set(false);
    this.userId.set('');
  }

  async spin(): Promise<void> {
    if (!this.canSpin()) return;

    this.error.set('');
    this.result.set('');
    this.showPopup.set(false);
    this.isSpinning.set(true);

    const items = this.wheelItems();
    const winnerIndex = Math.floor(Math.random() * items.length);
    const segmentAngle = 360 / items.length;
    const centerAngleFromTop = winnerIndex * segmentAngle + segmentAngle / 2;
    // Align selected segment center with the fixed top pointer.
    const targetAlignment = (360 - centerAngleFromTop) % 360;
    const turns = 5 + Math.floor(Math.random() * 2);
    const currentNormalized = ((this.rotation() % 360) + 360) % 360;
    const deltaToTarget = ((targetAlignment - currentNormalized) + 360) % 360;
    const finalRotation = this.rotation() + turns * 360 + deltaToTarget;
    this.rotation.set(finalRotation);

    window.setTimeout(async () => {
      const winningItem = items[winnerIndex];
      try {
        const response = await firstValueFrom(
          this.http.post<{ spin: SpinEntry; remainingSpins: number }>(
            '/api/spin',
            { result: winningItem },
            { headers: this.authHeaders() }
          )
        );
        this.result.set(winningItem);
        this.remainingSpins.set(response.remainingSpins);
        this.spinHistory.set([response.spin, ...this.spinHistory()]);
        this.showPopup.set(true);
      } catch (err: unknown) {
        const apiError = (err as { error?: { error?: string } })?.error?.error;
        this.error.set(apiError || 'Spin failed, please try again.');
        await this.loadHistory();
      } finally {
        this.isSpinning.set(false);
      }
    }, 4800);
  }

  closePopup(): void {
    this.showPopup.set(false);
  }

  private async loadConfig(): Promise<void> {
    try {
      const cfg = await firstValueFrom(this.http.get<ConfigResponse>('/api/config'));
      this.wheelItems.set(cfg.wheelItems);
      this.maxSpinsPerDay.set(cfg.maxSpinsPerDay);
      this.remainingSpins.set(cfg.maxSpinsPerDay);
    } catch (_err) {
      this.error.set('Unable to load game configuration.');
    }
  }

  private async loadHistory(): Promise<void> {
    if (!this.token) return;
    try {
      const data = await firstValueFrom(
        this.http.get<{ userId: string; spins: SpinEntry[] }>('/api/history', {
          headers: this.authHeaders()
        })
      );
      this.spinHistory.set(data.spins);
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      const usedToday = data.spins.filter(
        (entry) => new Date(entry.timestamp).getTime() >= today.getTime()
      ).length;
      this.remainingSpins.set(Math.max(0, this.maxSpinsPerDay() - usedToday));
    } catch (_err) {
      this.error.set('Unable to load spin history.');
    }
  }

  private authHeaders(): HttpHeaders {
    return new HttpHeaders({ Authorization: `Bearer ${this.token}` });
  }
}
