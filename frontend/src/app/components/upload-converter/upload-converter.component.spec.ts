import { ComponentFixture, TestBed } from '@angular/core/testing';
import { HttpClientTestingModule } from '@angular/common/http/testing'; // Use HttpClientTestingModule for service mocks
import { UploadConverterComponent } from './upload-converter.component';
import { PdfService } from '../../services/pdf';

// Mock PdfService to avoid actual service calls during testing
class MockPdfService {
  processPdf() { return Promise.resolve(); }
}

describe('UploadConverterComponent', () => {
  let component: UploadConverterComponent;
  let fixture: ComponentFixture<UploadConverterComponent>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [UploadConverterComponent, HttpClientTestingModule],
      providers: [
        { provide: PdfService, useClass: MockPdfService }
      ]
    })
      .compileComponents();

    fixture = TestBed.createComponent(UploadConverterComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });
});
