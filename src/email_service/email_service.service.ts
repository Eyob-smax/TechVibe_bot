import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as nodemailer from 'nodemailer';
import { escapeHtml } from '../bot/utils/post-text.js';

@Injectable()
export class EmailService {
  private transporter: nodemailer.Transporter;

  constructor(private readonly config: ConfigService) {
    this.transporter = nodemailer.createTransport({
      service: 'gmail',
      auth: {
        user: this.config.get<string>('EMAIL_USER'),
        pass: this.config.get<string>('EMAIL_PASS'),
      },
    });
  }

  private getTemplate(
    message: string,
    senderName: string,
    senderEmail: string,
    type: 'bot' | 'contact' = 'contact',
  ): string {
    if (type === 'contact') {
      return `
        <div style="font-family: Arial, sans-serif; line-height:1.5; color:#333;">
          <h2 style="color:#5c8a84;">New Contact Form Submission</h2>
          <p><strong>Name:</strong> ${escapeHtml(senderName)}</p>
          <p><strong>Email:</strong> ${escapeHtml(senderEmail)}</p>
          <p><strong>Message:</strong></p>
          <p style="background:#f3f4f6; padding:10px; border-radius:6px;">${escapeHtml(message).replace(/\n/g, '<br />')}</p>
          <hr style="margin:20px 0; border:none; border-top:1px solid #ddd;" />
          <p style="font-size:12px; color:#999;">This message was sent from your portfolio contact form.</p>
        </div>
      `;
    }

    return `
      <div style="font-family: Arial, sans-serif; line-height:1.5; color:#333;">
        <h2 style="color:#5c8a84;">AI Bot Response</h2>
        <p><strong>User:</strong> ${escapeHtml(senderName)} (${escapeHtml(senderEmail)})</p>
        <p><strong>AI Message:</strong></p>
        <p style="background:#f3f4f6; padding:10px; border-radius:6px;">${escapeHtml(message).replace(/\n/g, '<br />')}</p>
        <hr style="margin:20px 0; border:none; border-top:1px solid #ddd;" />
        <p style="font-size:12px; color:#999;">Generated automatically by TechVibe AI Bot.</p>
      </div>
    `;
  }

  async sendMail(
    subject: string,
    message: string,
    senderName?: string,
    senderEmail?: string,
    type?: 'bot' | 'contact',
  ) {
    const user = this.config.get<string>('EMAIL_USER');
    if (!user || !this.config.get<string>('EMAIL_PASS')) {
      throw new Error('EMAIL_USER and EMAIL_PASS are not set in .env');
    }

    await this.transporter.sendMail({
      from: `"TechVibe Bot" <${user}>`,
      to: this.config.get<string>('CONTACT_EMAIL') || 'eyobsmax@gmail.com',
      subject,
      html: this.getTemplate(
        message,
        senderName || 'Anonymous',
        senderEmail || '',
        type,
      ),
      ...(senderEmail ? { replyTo: senderEmail } : {}),
    });
  }
}
