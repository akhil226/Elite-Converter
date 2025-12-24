import { Component, signal, ChangeDetectorRef, OnInit } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { CommonModule } from '@angular/common';

@Component({
  selector: 'app-root',
  imports: [RouterOutlet, CommonModule],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App implements OnInit {
  protected readonly title = signal('frontend');
  isLoading = true;
  showFailsafe = false;

  constructor(private cdr: ChangeDetectorRef) { }

  ngOnInit() {
    console.log('System Init: Starting Timer...');

    // Normal Transition
    setTimeout(() => {
      console.log('System Init: Timer Complete. Switching state.');
      this.isLoading = false;
      this.cdr.detectChanges(); // Force update
    }, 1500);

    // Failsafe: If stuck for 5 seconds, show manual override
    setTimeout(() => {
      if (this.isLoading) {
        console.warn('System Init: Slow startup detected. Enabling failsafe.');
        this.showFailsafe = true;
        this.cdr.detectChanges();
      }
    }, 5000);
  }

  forceStart() {
    this.isLoading = false;
    this.cdr.detectChanges();
  }
}
