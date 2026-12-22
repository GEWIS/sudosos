/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

/**
 * This is the page of pdf-service.
 *
 * @module internal/pdf
 */

import { EntityManager, EntityTarget, FindOptionsOrder, FindOptionsWhere, ObjectLiteral } from 'typeorm';
import Pdf from '../../entity/file/pdf-file';
import User from '../../entity/user/user';
import FileService from '../file-service';
import { NotFoundError, PdfError } from '../../errors';
import WithManager, { runInSerialTransaction } from '../../database/with-manager';
import { postCompileHtml } from '@gewis/pdf-compiler-ts';
import { createClient } from '@gewis/pdf-compiler-ts/dist/client/client';
import Config from '../../config';
import { ReturnFileType } from '../../helpers/pdf';
import { hashJSON } from '../../helpers/hash';
import { lockRows } from '../../helpers/lock-users';
import { getConfiguredLogger } from '../../helpers/logging';
import { PdfVersionResponse } from '../../controller/response/simple-file-response';

export type PdfTemplateParameters = Record<string, any>;

export const PdfCompiler = {
  async compile(html: string): Promise<Buffer> {
    try {
      const data = await postCompileHtml<true>({
        client: createClient({ baseUrl: Config.get().pdf.htmlPdfGeneratorUrl }),
        body: { html },
        parseAs: 'stream',
      });

      if (data.response.status !== 200) {
        const errorText = await data.response.text().catch(() => 'Unknown error');
        throw new PdfError(`HTML PDF generation failed: ${data.response.status} ${errorText}`);
      }

      return Buffer.from(await data.response.arrayBuffer());
    } catch (error: any) {
      if (error instanceof PdfError) throw error;
      throw new PdfError(`HTML PDF generation failed: ${error?.message ?? String(error)}`);
    }
  },
};

/**
 * Turns an entity into HTML and PDF bytes. One subclass per document type.
 */
export abstract class PdfService<T, P extends PdfTemplateParameters> extends WithManager {
  abstract getParameters(entity: T): Promise<P>;

  abstract render(params: P): string;

  async html(entity: T): Promise<Buffer> {
    return Buffer.from(this.render(await this.getParameters(entity)), 'utf-8');
  }

  async pdf(entity: T): Promise<Buffer> {
    return this.compile(await this.getParameters(entity));
  }

  async output(entity: T, fileType: ReturnFileType): Promise<Buffer> {
    return fileType === ReturnFileType.PDF ? this.pdf(entity) : this.html(entity);
  }

  protected compile(params: P): Promise<Buffer> {
    return PdfCompiler.compile(this.render(params));
  }
}

/**
 * A PdfService whose output is a record we send to people. Once stored, a
 * version is frozen; a changed document adds a version.
 */
export abstract class StoredPdfService<
  T extends { id: number; version: number; pdfs?: S[] }, S extends Pdf, P extends PdfTemplateParameters,
> extends PdfService<T, P> {
  abstract readonly location: string;

  abstract readonly pdfConstructor: new () => S;

  /** The relation from the stored pdf to its document, such as `invoice`. */
  abstract readonly documentRelation: string;

  abstract getOwner(entity: T): User;

  /** Whether the document is issued. A draft is rendered live and never stored. */
  abstract isIssued(entity: T): boolean;

  /** Every stored version, newest first. */
  async getVersions(documentId: number): Promise<S[]> {
    return this.findVersions(this.manager, documentId);
  }

  private findVersions(manager: EntityManager, documentId: number): Promise<S[]> {
    return manager.find(this.pdfConstructor, {
      where: { [this.documentRelation]: { id: documentId } } as FindOptionsWhere<S>,
      order: { documentVersion: 'DESC', id: 'DESC' } as FindOptionsOrder<S>,
    });
  }

  /** One stored version of the document, or undefined when the document has no such pdf. */
  async getVersion(documentId: number, pdfId: number): Promise<S | undefined> {
    const pdf = await this.manager.findOne(this.pdfConstructor, {
      where: { id: pdfId, [this.documentRelation]: { id: documentId } } as FindOptionsWhere<S>,
    });
    return pdf ?? undefined;
  }

  /** The bytes of a stored version. */
  async readVersion(pdf: S): Promise<Buffer> {
    return new FileService(this.location).getFile(pdf);
  }

  private static recordVersion<T extends { pdfs?: S[] }, S extends Pdf>(entity: T, pdf: S): S {
    if (entity.pdfs) {
      const index = entity.pdfs.findIndex((existing) => existing.id === pdf.id);
      if (index >= 0) entity.pdfs[index] = pdf;
      else entity.pdfs.push(pdf);
    }
    return pdf;
  }

  /** The stored pdf of the document as it is now. Renders and adds a version when there is none yet. */
  async getOrCreate(entity: T): Promise<S> {
    const [current] = await this.getVersions(entity.id);
    if (current && current.documentVersion >= entity.version) {
      return StoredPdfService.recordVersion(entity, current);
    }

    const params = await this.getParameters(entity);
    const hash = hashJSON(params);
    const data = current?.hash === hash ? undefined : await this.compile(params);

    const pdf = await runInSerialTransaction(this.manager, async (manager) => {
      const Target = entity.constructor as EntityTarget<ObjectLiteral>;
      // The lock makes concurrent requests for the same version store it once.
      await lockRows(manager, Target, [entity.id]);
      if (!(await manager.existsBy(Target, { id: entity.id }))) {
        throw new NotFoundError(`${entity.constructor.name} ${entity.id} does not exist.`);
      }
      const [stored] = await this.findVersions(manager, entity.id);
      if (stored && stored.documentVersion >= entity.version) return stored;
      if (stored?.hash === hash) {
        // The document changed, but not in what is printed.
        await manager.update<Pdf>(this.pdfConstructor, stored.id, { documentVersion: entity.version });
        stored.documentVersion = entity.version;
        return stored;
      }

      return new FileService(this.location).uploadPdf(
        Object.assign(new this.pdfConstructor(), {
          [this.documentRelation]: { id: entity.id },
          createdBy: this.getOwner(entity),
          hash,
          documentVersion: entity.version,
        }),
        data ?? await this.compile(params),
        manager,
      );
    });
    return StoredPdfService.recordVersion(entity, pdf);
  }

  /** The bytes of the document as it is now: live for a draft, stored once issued. */
  async download(entity: T): Promise<Buffer> {
    if (!this.isIssued(entity)) return this.pdf(entity);
    return this.readVersion(await this.getOrCreate(entity));
  }

  /** Store the pdf of a document that was just issued or changed. Never throws: a failure is logged, and the next request stores it. */
  async storeIssued(entity: T): Promise<void> {
    if (!this.isIssued(entity)) return;
    try {
      await this.getOrCreate(entity);
    } catch (error) {
      getConfiguredLogger('StoredPdfService').error('pdf.store_issued.failed', {
        documentId: entity.id,
        type: this.pdfConstructor.name,
      }, error);
    }
  }

  static asPdfVersionResponse(pdf: Pdf): PdfVersionResponse {
    return { id: pdf.id, createdAt: pdf.createdAt.toISOString() };
  }
}
